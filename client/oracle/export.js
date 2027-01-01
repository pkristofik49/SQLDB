import { dateParts } from '../result-cell.js';
import { string, fail } from '../export-values.js';
export const mergeSource = 'dual';
function oracleText(text) {
  if (text.length < 1000) return string(text);
  // Stay below the Oracle literal limit even with multibyte characters.
  return text
    .match(/[\s\S]{1,950}/gu)
    .map((chunk) => 'TO_CLOB(' + string(chunk) + ')')
    .join(' || ');
}

export function wrap(statement, blobs) {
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
export function blob(hex, type, blobs) {
  if (!hex) return 'EMPTY_BLOB()';
  if (hex.length > 4000) {
    if (!/BLOB/i.test(type)) fail('invalidValue');
    const name = 'l_sqldb_blob_' + (blobs.length + 1);
    blobs.push({ name, hex });
    return name;
  }
  return 'HEXTORAW(' + string(hex) + ')';
}
export function textValue(text, type) {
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
