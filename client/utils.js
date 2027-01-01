export function isBlob(value) {
  return (
    typeof value?.$sqldbBlob === 'string' && Object.keys(value).length === 1
  );
}

export function cellText(value) {
  if (value === null || value === undefined) return 'NULL';
  if (isBlob(value)) return value.$sqldbBlob;
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function toCsv(columns, rows) {
  const escape = (v) => {
    let text = v === null || v === undefined ? '' : cellText(v);
    if (/^[=+\-@\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return (
    '\uFEFF' +
    [columns.map((c) => c.name), ...rows]
      .map((row) => row.map(escape).join(';'))
      .join('\r\n')
  );
}

export function quoteIdentifier(name) {
  return `"${name.replaceAll('"', '""')}"`;
}
export function tableQuery(object) {
  return (
    'SELECT *\nFROM ' +
    quoteIdentifier(object.schema) +
    '.' +
    quoteIdentifier(object.name) +
    ';'
  );
}
