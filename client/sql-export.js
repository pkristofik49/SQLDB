import { tokenize } from './sql-statements.js';
import { cellText, isBlob, quoteIdentifier as quote } from './utils.js';
import { fail } from './export-values.js';
import { adapterFor } from './adapters.js';

function identifier(sql, token, engine) {
  if (!token) return;
  const raw = sql.slice(token.start, token.end);
  if (token.kind === 'word') return adapterFor(engine).dialect.normalize(raw);
  if (token.kind !== 'literal' || raw[0] === "'") return;
  if (raw[0] !== '"' && !adapterFor(engine).dialect.extraQuotes) return;
  return raw.slice(1, -1).replaceAll(raw[0].repeat(2), raw[0]);
}

export function targetName(text, engine) {
  const tokens = tokenize(text, engine);
  const name = identifier(text, tokens.at(-1), engine);
  if (!name) return;
  if (tokens.length === 1) return { name, schema: '' };
  if (tokens.length !== 3 || tokens[1].word !== '.') return;
  const schema = identifier(text, tokens[0], engine);
  if (schema) return { schema, name };
}

// Infer a target only from direct columns of a single table. In particular,
// never treat a calculated value aliased as "id" as the primary key.
export function inferTable(sql, engine) {
  const tokens = tokenize(sql, engine);
  if (tokens[0]?.word !== 'SELECT') return;
  let i = 1;
  if (['ALL', 'DISTINCT'].includes(tokens[i]?.word)) i++;
  const names = [];
  const read = () => identifier(sql, tokens[i++], engine);
  for (;;) {
    let name = tokens[i]?.word === '*' ? tokens[i++].word : read();
    if (tokens[i]?.word === '.') {
      i++;
      name = tokens[i]?.word === '*' ? tokens[i++].word : read();
    }
    if (!name) return;
    if (tokens[i]?.word === 'AS') {
      i++;
      if (!read()) return;
    } else if (tokens[i]?.word !== 'FROM' && tokens[i]?.word !== ',') {
      if (!read()) return;
    }
    names.push(name);
    if (tokens[i++]?.word !== ',') break;
  }
  if (tokens[i - 1]?.word !== 'FROM') return;
  let name = read(),
    schema = '';
  if (tokens[i]?.word === '.') {
    i++;
    schema = name;
    name = read();
  }
  if (!name || schema == null) return;
  const tail = [
    'WHERE',
    'ORDER',
    'GROUP',
    'HAVING',
    'LIMIT',
    'OFFSET',
    'FETCH',
    'FOR',
    ';',
  ];
  if (tokens[i] && !tail.includes(tokens[i].word)) {
    if (tokens[i]?.word === 'AS') i++;
    if (!read()) return;
  }
  if (tokens[i] && !tail.includes(tokens[i].word)) return;
  if (
    tokens
      .slice(i)
      .some((t) =>
        ['UNION', 'INTERSECT', 'EXCEPT', 'MINUS', 'JOIN'].includes(t.word),
      )
  )
    return;
  if (names.includes('*') && names.length !== 1) return;
  return { name, schema, names: names[0] === '*' ? null : names };
}

function literal(value, type, policy, blobs) {
  if (value == null) return 'NULL';
  if (isBlob(value)) {
    const hex = cellText(value);
    if (!/^(?:[\dA-F]{2})*$/i.test(hex)) fail('invalidValue');
    return policy.blob(hex, type, blobs);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  const text = cellText(value);
  if (text.includes('\0')) fail('invalidValue');
  return policy.textValue(text, type);
}

export function sqlExport(format, columns, rows, { table, engine, keys }) {
  if (!table?.name) fail('targetRequired');
  const target = [table.schema, table.name]
    .filter(Boolean)
    .map(quote)
    .join('.');
  const names = table.names ?? columns.map((col) => col.name);
  const policy = adapterFor(engine).sqlExport;
  const { normalize = (s) => s, wrap = (s) => s } = policy;
  const unique = new Set(names.map(normalize));
  if (unique.size !== columns.length || names.length !== columns.length)
    fail('ambiguous');
  const ids = names.map(quote);
  const keyIndexes = (keys ?? []).map((key) =>
    names.findIndex((name) => normalize(name) === normalize(key)),
  );
  const merge = format === 'merge';
  if (merge && (!keyIndexes.length || keyIndexes.includes(-1))) fail('noKey');
  const rest = ids.flatMap((_, i) => (keyIndexes.includes(i) ? [] : [i]));
  const list = '(' + ids.join(', ') + ')';
  const commands = rows.map((row) => {
    const blobs = [];
    const values = row.map((v, i) =>
      literal(v, columns[i].type, policy, blobs),
    );
    const insert = list + ' VALUES (' + values.join(', ') + ')';
    const into = 'INSERT INTO ' + target + ' ' + insert;
    if (!merge) return wrap(into + ';', blobs);
    if (keyIndexes.some((i) => row[i] == null)) fail('noKey');
    if (policy.merge) return policy.merge({ into, keyIndexes, ids, rest });
    const source = policy.mergeSource;
    const on = keyIndexes.map((i) => 't.' + ids[i] + ' = ' + values[i]);
    const changes = rest.map((i) => ids[i] + ' = ' + values[i]);
    const statement = [
      'MERGE INTO ' + target + ' t',
      'USING ' + source + ' ON (' + on.join(' AND ') + ')',
      ...(changes.length
        ? ['WHEN MATCHED THEN UPDATE SET ' + changes.join(', ')]
        : []),
      'WHEN NOT MATCHED THEN INSERT ' + insert + ';',
    ].join('\n');
    return wrap(statement, blobs);
  });
  return commands.join('\n') + (commands.length ? '\n' : '');
}
