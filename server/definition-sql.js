// Quote identifiers and literals separately; never edit literals in source DDL.
export const quoteIdentifier = (value) => `"${value.replaceAll('"', '""')}"`;
export const quoteLiteral = (value) => `'${value.replaceAll("'", "''")}'`;
export const qualifiedName = (object, includeSchema) =>
  (includeSchema ? quoteIdentifier(object.schema) + '.' : '') +
  quoteIdentifier(object.name);
export const terminateSql = (sql) =>
  sql.trimEnd().endsWith(';') ? sql.trim() : sql.trim() + ';';

// PostgreSQL's native index DDL may qualify its table. Strip only matching
// identifier tokens, preserving strings, dollar quotes and SQL comments.
export function omitSchema(sql, schema) {
  let result = '',
    offset = 0;
  const pattern = new RegExp(
    [
      '\\s+',
      '--[^\\r\\n]*',
      '/\\*',
      "(?:[eE])?'",
      '\\$[\\w]*\\$',
      '"(?:[^"]|"")*"',
      '[\\p{L}_][\\p{L}\\p{N}_$]*',
      '.',
    ].join('|'),
    'guy',
  );
  while (offset < sql.length) {
    pattern.lastIndex = offset;
    const token = pattern.exec(sql)?.[0] || sql[offset];
    let end = offset + token.length;
    if (token === '/*') {
      let depth = 1;
      while (end < sql.length && depth) {
        if (sql.slice(end, end + 2) === '/*') {
          depth++;
          end += 2;
        } else if (sql.slice(end, end + 2) === '*/') {
          depth--;
          end += 2;
        } else end++;
      }
    } else if (token.endsWith("'") && /^e?'$/i.test(token)) {
      while (end < sql.length) {
        if (/^e/i.test(token) && sql[end] === '\\') {
          end += 2;
          continue;
        }
        if (sql[end++] !== "'") continue;
        if (sql[end] !== "'") break;
        end++;
      }
    } else if (token.startsWith('$') && token.endsWith('$')) {
      const close = sql.indexOf(token, end);
      end = close < 0 ? sql.length : close + token.length;
    } else {
      const identifier = token.startsWith('"')
        ? token.slice(1, -1).replaceAll('""', '"')
        : /^[\p{L}_]/u.test(token)
          ? token.toLowerCase()
          : null;
      if (identifier === schema) {
        const dot = /^\s*\.\s*(?=[\p{L}_"])/u.exec(sql.slice(end));
        if (dot) {
          offset = end + dot[0].length;
          continue;
        }
      }
    }
    result += sql.slice(offset, end);
    offset = end;
  }
  return result;
}
