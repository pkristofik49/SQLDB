import { tokenize } from './sql-statements.js';
import { cellText, isBlob, quoteIdentifier as quote } from './utils.js';
import { dateParts } from './result-cell.js';

function fail(key) {
  throw Object.assign(new Error(key), { translationKey: 'export.' + key });
}

function identifier(sql, token, engine) {
  if (!token) return;
  const raw = sql.slice(token.start, token.end);
  if (token.kind === 'word') {
    if (engine === 'oracle') return raw.toUpperCase();
    return engine === 'postgres' ? raw.toLowerCase() : raw;
  }
  if (token.kind !== 'literal' || raw[0] === "'") return;
  if (raw[0] !== '"' && engine !== 'sqlite') return;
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

const string = (s) => "'" + s.replaceAll("'", "''") + "'";

function oracleText(text) {
  if (text.length < 1000) return string(text);
  // Stay below the Oracle literal limit even with multibyte characters.
  return text
    .match(/[\s\S]{1,950}/gu)
    .map((chunk) => 'TO_CLOB(' + string(chunk) + ')')
    .join(' || ');
}

function oracleBlock(statement, blobs) {
  if (!blobs.length) return statement;
  const lines = ['DECLARE'];
  for (const { name } of blobs) lines.push('  ' + name + ' BLOB;');
  lines.push('BEGIN');
  for (const { name, hex } of blobs) {
    lines.push(
      '  DBMS_LOB.CREATETEMPORARY(' + name + ', FALSE, DBMS_LOB.CALL);',
    );
    for (let i = 0; i < hex.length; i += 4000) {
      const part = hex.slice(i, i + 4000);
      lines.push(
        '  DBMS_LOB.WRITEAPPEND(' +
          name +
          ', ' +
          part.length / 2 +
          ', HEXTORAW(' +
          string(part) +
          '));',
      );
    }
  }
  lines.push('  ' + statement);
  for (const { name } of blobs)
    lines.push('  DBMS_LOB.FREETEMPORARY(' + name + ');');
  lines.push('END;', '/');
  return lines.join('\n');
}

function literal(value, type, engine, blobs) {
  if (value == null) return 'NULL';
  if (isBlob(value)) {
    const hex = cellText(value);
    if (!/^(?:[\dA-F]{2})*$/i.test(hex)) fail('invalidValue');
    if (engine === 'postgres') return 'decode(' + string(hex) + ", 'hex')";
    if (engine === 'oracle') {
      if (!hex) return 'EMPTY_BLOB()';
      if (hex.length > 4000) {
        if (!/BLOB/i.test(type)) fail('invalidValue');
        const name = 'l_sqldb_blob_' + (blobs.length + 1);
        blobs.push({ name, hex });
        return name;
      }
      return 'HEXTORAW(' + string(hex) + ')';
    }
    return 'X' + string(hex);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  const text = cellText(value);
  if (text.includes('\0')) fail('invalidValue');
  if (engine === 'oracle') {
    if (/^(DATE|TIMESTAMP)/i.test(type)) {
      const parts = dateParts(text);
      if (parts) {
        const [y, m, d, time] = parts;
        const date = [y, m, d].join('-');
        if (/^DATE$/i.test(type))
          return (
            "TO_DATE('" +
            date +
            ' ' +
            (time || '00:00:00') +
            "', 'YYYY-MM-DD HH24:MI:SS')"
          );
        const ms = text.match(/\.\d+/)?.[0] ?? '';
        if (/TIME ZONE/i.test(type) && text.endsWith('Z'))
          return (
            "TO_TIMESTAMP_TZ('" +
            text.slice(0, -1).replace('T', ' ') +
            " +00:00', 'YYYY-MM-DD HH24:MI:SS.FF TZH:TZM')"
          );
        return "TIMESTAMP '" + date + ' ' + time + ms + "'";
      }
    }
    if (text === '' && /CLOB/i.test(type)) return 'EMPTY_CLOB()';
    return oracleText(text);
  }
  if (engine === 'postgres' && ['1082', '1114'].includes(type)) {
    // pg represents a local date or timestamp as a JS Date on the wire.
    const parts = dateParts(text);
    if (parts) {
      const [y, m, d, time] = parts;
      const day = [y, m, d].join('-');
      if (type === '1082') return 'DATE ' + string(day);
      const fraction = text.match(/\.\d+/)?.[0] ?? '';
      return 'TIMESTAMP ' + string(day + ' ' + time + fraction);
    }
  }
  if (engine === 'postgres' && text.includes('\\'))
    return 'E' + string(text.replaceAll('\\', '\\\\'));
  return string(text);
}

export function sqlExport(format, columns, rows, { table, engine, keys }) {
  if (!table?.name) fail('targetRequired');
  const target = [table.schema, table.name]
    .filter(Boolean)
    .map(quote)
    .join('.');
  const names = table.names ?? columns.map((col) => col.name);
  const normalize = (s) => (engine === 'sqlite' ? s.toUpperCase() : s);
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
      literal(v, columns[i].type, engine, blobs),
    );
    const insert = list + ' VALUES (' + values.join(', ') + ')';
    const into = 'INSERT INTO ' + target + ' ' + insert;
    if (!merge) return oracleBlock(into + ';', blobs);
    if (keyIndexes.some((i) => row[i] == null)) fail('noKey');
    if (engine === 'sqlite') {
      const conflict = keyIndexes.map((i) => ids[i]).join(', ');
      const update = rest.map((i) => ids[i] + ' = excluded.' + ids[i]);
      return (
        into +
        '\nON CONFLICT (' +
        conflict +
        ') DO ' +
        (update.length ? 'UPDATE SET ' + update.join(', ') : 'NOTHING') +
        ';'
      );
    }
    const source = engine === 'oracle' ? 'dual' : '(VALUES (1)) s(n)';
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
    return oracleBlock(statement, blobs);
  });
  return commands.join('\n') + (commands.length ? '\n' : '');
}
