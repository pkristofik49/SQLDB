import { tableBody } from './oracle-constraints.js';
import { tokenize } from './sql-statements.js';
import { quoteIdentifier as quote } from './utils.js';
import { identifier, remapSchema, commentChanges } from './migration-ddl.js';
import { comparisonKey } from './comparison.js';
import { omitTableStorage } from './oracle-storage.js';

function columnParts(def, engine) {
  const tokens = tokenize(def, engine);
  let depth = 0;
  const outer = tokens.filter(({ word }) => {
    if (word === '(') depth++;
    if (word === ')') depth--;
    return !depth;
  });
  const word = (i) => outer[i]?.word;
  const complex = [
    'CONSTRAINT',
    'REFERENCES',
    'CHECK',
    'PRIMARY',
    'UNIQUE',
    'GENERATED',
    'COLLATE',
    'IDENTITY',
    'INVISIBLE',
    'VIRTUAL',
    'DISABLE',
    'AS',
  ];
  if (outer.some(({ word }) => complex.includes(word))) return null;
  let end = outer.length;
  if (word(end - 1) === 'ENABLE') end--;
  let nullable = true;
  if (word(end - 1) === 'NULL' && word(end - 2) !== 'DEFAULT') {
    end--;
    if (word(end - 1) === 'NOT') {
      nullable = false;
      end--;
    }
  }
  const pos = outer.findIndex((t) => t.word === 'DEFAULT');
  if (pos >= 0 && word(pos + 1) === 'ON') return null;
  const type = def.slice(0, outer[pos >= 0 ? pos : end]?.start).trim();
  const value =
    pos < 0 ? null : def.slice(outer[pos].end, outer[end]?.start).trim();
  if (!type || value === '') return null;
  return { type, value, nullable };
}

function table(data, plan, side) {
  const { engine, config } = plan;
  const columns = new Map();
  const constraints = new Map();
  const key = (sql) => comparisonKey(sql, side.schema, config, 'TABLE');
  let suffix = '';
  if (data.columns) {
    for (const c of data.columns) {
      const def =
        c.type +
        (c.defaultValue == null ? '' : ' DEFAULT ' + c.defaultValue) +
        (c.nullable ? '' : ' NOT NULL');
      columns.set(c.name, { def, key: key(def), primary: c.primaryKey });
    }
  } else {
    const ddl =
      engine === 'oracle' && config.ignoreStorage
        ? omitTableStorage(data.sql)
        : data.sql;
    const body = tableBody(ddl, engine);
    if (!body) return null;
    suffix = key('CREATE TABLE t(x NUMBER)' + ddl.slice(body.end));
    for (const { clause, constraint } of body.slots) {
      const tokens = tokenize(clause, engine);
      const first = tokens[0];
      if (constraint) {
        const named = first.word === 'CONSTRAINT';
        const name = named ? identifier(clause, tokens[1], engine) : null;
        const kind = tokens[named ? 2 : 0]?.word;
        const id = key(clause);
        if (constraints.has(id)) return null;
        constraints.set(id, { name, kind, clause });
      } else {
        const name = identifier(clause, first, engine);
        if (
          !name ||
          columns.has(name) ||
          ['CONSTRAINT', 'SUPPLEMENTAL', 'PERIOD'].includes(first.word)
        )
          return null;
        const def = clause.slice(first.end).trim();
        columns.set(name, { def, key: key(def) });
      }
    }
  }
  return { columns, constraints, suffix };
}

function modify(plan, column, wanted, existing) {
  const { engine, name, config } = plan;
  const a = columnParts(wanted, engine);
  const b = columnParts(existing, engine);
  if (!a || !b || engine === 'sqlite') return [];
  const differs = (field) =>
    comparisonKey(a[field] ?? '', plan.from.schema, config, 'TABLE') !==
    comparisonKey(b[field] ?? '', plan.to.schema, config, 'TABLE');
  const sql = 'ALTER TABLE ' + name;
  const changes = [];
  if (engine === 'oracle') {
    if (differs('type')) changes.push(remapSchema(a.type, plan));
    if (differs('value'))
      changes.push('DEFAULT ' + remapSchema(a.value ?? 'NULL', plan));
    if (a.nullable !== b.nullable)
      changes.push(a.nullable ? 'NULL' : 'NOT NULL');
    return changes.length
      ? [sql + ' MODIFY (' + column + ' ' + changes.join(' ') + ');']
      : [];
  }
  if (differs('type')) changes.push('TYPE ' + remapSchema(a.type, plan));
  if (differs('value'))
    changes.push(
      a.value == null
        ? 'DROP DEFAULT'
        : 'SET DEFAULT ' + remapSchema(a.value, plan),
    );
  if (a.nullable !== b.nullable)
    changes.push(a.nullable ? 'DROP NOT NULL' : 'SET NOT NULL');
  return changes.map(
    (part) => sql + ' ALTER COLUMN ' + column + ' ' + part + ';',
  );
}

export function alterTable(plan, desired, current) {
  const a = table(desired, plan, plan.from);
  const b = table(current, plan, plan.to);
  if (!a || !b) return [];
  const { name, engine } = plan;
  const alter = 'ALTER TABLE ' + name + ' ';
  const sql = [];
  const removed = new Set();
  const pending = [];
  const unsupported = new Set();
  // Never propose dropping a column just because the other side used a
  // different case. Quoted and unquoted names can be ambiguous.
  const former = new Set(
    [...b.columns.keys()]
      .filter((name) => !a.columns.has(name))
      .map((name) => name.toUpperCase()),
  );
  for (const col of a.columns.keys())
    if (!b.columns.has(col) && former.has(col.toUpperCase())) return [];
  if (a.suffix !== b.suffix) plan.partial = true;
  for (const [key, c] of b.constraints) {
    if (a.constraints.has(key)) continue;
    if (engine !== 'sqlite' && c.name)
      sql.push(alter + 'DROP CONSTRAINT ' + quote(c.name) + ';');
    else if (engine === 'oracle' && c.kind === 'PRIMARY')
      sql.push(alter + 'DROP PRIMARY KEY;');
    else {
      unsupported.add(c.kind);
      plan.partial = true;
    }
  }
  const order = [...b.columns.keys()].filter((col) => a.columns.has(col));
  for (const [col, next] of a.columns) {
    const prev = b.columns.get(col);
    const column = quote(col);
    if (next.primary !== prev?.primary && (next.primary || prev?.primary))
      plan.partial = true;
    if (!prev) {
      order.push(col);
      const def = column + ' ' + remapSchema(next.def, plan);
      if (
        engine === 'sqlite' &&
        /\b(PRIMARY|UNIQUE|GENERATED)\b/i.test(next.def)
      )
        plan.partial = true;
      else
        sql.push(
          alter +
            (engine === 'oracle' ? 'ADD (' + def + ')' : 'ADD COLUMN ' + def) +
            ';',
        );
    } else if (prev.key !== next.key) {
      const edits = modify(plan, column, next.def, prev.def);
      if (!edits.length) plan.partial = true;
      sql.push(...edits);
    }
  }
  plan.orderDiff = [...a.columns.keys()].some((col, i) => order[i] !== col);
  for (const [col, prev] of b.columns) {
    if (a.columns.has(col)) continue;
    removed.add(col);
    if (engine === 'sqlite' && (prev.primary || /\bPRIMARY\b/i.test(prev.def)))
      plan.partial = true;
    else sql.push(alter + 'DROP COLUMN ' + quote(col) + ';');
  }
  for (const [key, c] of a.constraints) {
    if (b.constraints.has(key)) continue;
    if (engine === 'sqlite' || unsupported.has(c.kind)) plan.partial = true;
    else pending.push(c);
  }
  pending.sort(
    (x, y) => Number(x.kind === 'FOREIGN') - Number(y.kind === 'FOREIGN'),
  );
  for (const c of pending)
    sql.push(alter + 'ADD ' + remapSchema(c.clause, plan) + ';');
  return sql.concat(
    commentChanges(plan, desired.comments, current.comments, removed),
  );
}
