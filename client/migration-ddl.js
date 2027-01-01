import { adapterFor } from './adapters.js';
import { splitSqlStatements, tokenize } from './sql-statements.js';
import { quoteIdentifier as quote } from './utils.js';

export function identifier(text, token, engine) {
  if (!token) return null;
  const raw = text.slice(token.start, token.end);
  const { dialect } = adapterFor(engine);
  if (token.kind === 'word') return dialect.normalize(raw);
  if (raw.startsWith('"')) return raw.slice(1, -1).replaceAll('""', '"');
  if (dialect.extraQuotes && raw.startsWith('`'))
    return raw.slice(1, -1).replaceAll('``', '`');
  return null;
}

// Rewrite only actual qualifiers. Text in comments, strings and quoted
// identifiers containing dots must survive the move between schemas.
export function remapSchema(sql, plan) {
  const { engine, from, to } = plan;
  if (
    !sql ||
    from.schema === to.schema ||
    !adapterFor(engine).engine.capabilities.schemas
  )
    return sql;
  const tokens = tokenize(sql, engine);
  let result = '';
  let offset = 0;
  for (const [i, token] of tokens.entries()) {
    if (
      tokens[i + 1]?.word !== '.' ||
      identifier(sql, token, engine) !== from.schema
    )
      continue;
    result += sql.slice(offset, token.start) + quote(to.schema);
    offset = token.end;
  }
  return result + sql.slice(offset);
}

export function readDdl(item, plan) {
  const { engine } = plan;
  const data = item.metadata ?? {};
  const comments = new Map();
  if (data.columns) {
    if (plan.config.includeComments) {
      for (const c of [data, ...data.columns])
        if (c.comment != null)
          comments.set(
            c.name ?? null,
            "'" + c.comment.replaceAll("'", "''") + "'",
          );
    }
    return { columns: data.columns, comments };
  }
  const [head, ...rest] = splitSqlStatements(
    data.definition ?? item.text,
    engine,
  );
  if (!head) return null;
  for (const statement of rest) {
    const sql = statement.sql;
    const tokens = tokenize(sql, engine);
    const word = (i) => tokens[i]?.word;
    if (word(0) !== 'COMMENT' || word(1) !== 'ON') return null;
    const is = tokens.findIndex((t) => t.word === 'IS');
    const literal = tokens[is + 1];
    if (is < 4 || literal?.kind !== 'literal') return null;
    const column =
      word(2) === 'COLUMN' ? identifier(sql, tokens[is - 1], engine) : null;
    if (word(2) === 'COLUMN' && !column) return null;
    comments.set(column, sql.slice(literal.start, literal.end));
  }
  return { sql: head.sql.replace(/;$/, ''), comments };
}

export function commentChanges(plan, desired, current = new Map(), removed) {
  const { name, engine, type } = plan;
  const lines = [];
  for (const col of new Set([...desired.keys(), ...current.keys()])) {
    if (removed?.has(col) || desired.get(col) === current.get(col)) continue;
    const object =
      col == null
        ? (adapterFor(engine).migrations.commentType ?? type) + ' ' + name
        : 'COLUMN ' + name + '.' + quote(col);
    const literal =
      desired.get(col) ?? adapterFor(engine).migrations.emptyComment ?? 'NULL';
    lines.push('COMMENT ON ' + object + ' IS ' + literal + ';');
  }
  return lines;
}

export function createObject(plan, sql) {
  const { engine, type, name, to } = plan;
  const tokens = tokenize(sql, engine);
  const word = (i) => tokens[i]?.word;
  if (word(0) !== 'CREATE') return null;
  let i = 1;
  const modifiers = ['UNIQUE', 'BITMAP', 'GLOBAL', 'TEMPORARY', 'TEMP'];
  while (modifiers.includes(word(i))) i++;
  for (const part of type.split(' ')) if (word(i++) !== part) return null;
  if (word(i) === 'IF' && word(i + 1) === 'NOT' && word(i + 2) === 'EXISTS')
    i += 3;
  const last = word(i + 1) === '.' ? i + 2 : i;
  if (!identifier(sql, tokens[last], engine)) return null;
  // PostgreSQL places indexes in the schema of the indexed table.
  const pgIndex =
    type === 'INDEX' && adapterFor(engine).migrations.unqualifiedIndex;
  let tail = sql.slice(tokens[last].end);
  if (pgIndex && word(last + 1) === 'ON') {
    const table = word(last + 2) === 'ONLY' ? last + 3 : last + 2;
    if (tokens[table] && word(table + 1) !== '.') {
      const pos = tokens[table].start - tokens[last].end;
      tail = tail.slice(0, pos) + quote(to.schema) + '.' + tail.slice(pos);
    }
  }
  return (
    sql.slice(0, tokens[i].start) +
    (pgIndex ? quote(to.name) : name) +
    remapSchema(tail, plan) +
    ';'
  );
}
