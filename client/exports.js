import { toCsv, cellText, isBlob } from './utils.js';
import { sqlExport } from './sql-export.js';

export const exportFormats = ['csv', 'json', 'xml', 'xlsx', 'insert', 'merge'];
const json = (value) =>
  JSON.stringify(
    value,
    (key, item) => (typeof item === 'bigint' ? item.toString() : item),
    2,
  );

export function toJson(columns, rows) {
  // Positional rows preserve duplicate names and empty-result metadata.
  return (
    json({
      columns: columns.map((column) => ({
        name: column.name,
        type: column.type ?? '',
      })),
      rows,
    }) + '\n'
  );
}

const invalidXml =
  /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu;
function xmlText(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
    .replaceAll('\r', '&#13;')
    .replaceAll('\n', '&#10;')
    .replaceAll('\t', '&#9;');
}
function xmlValue(value) {
  const text = typeof value === 'object' ? json(value) : String(value);
  invalidXml.lastIndex = 0;
  if (!invalidXml.test(text)) return { text: xmlText(text), encoding: '' };
  // XML 1.0 cannot contain these characters, even as numeric references.
  invalidXml.lastIndex = 0;
  const encoded = json(value).replace(
    invalidXml,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return { text: xmlText(encoded), encoding: ' encoding="json"' };
}

export function toXml(columns, rows) {
  const header = columns
    .map((column, index) => {
      const name = xmlValue(column.name),
        type = xmlValue(column.type ?? '');
      return (
        '    <column ' +
        'index="' +
        (index + 1) +
        '" name="' +
        name.text +
        '"' +
        name.encoding.replace('encoding=', 'nameEncoding=') +
        ' type="' +
        type.text +
        '"' +
        type.encoding.replace('encoding=', 'typeEncoding=') +
        '/>'
      );
    })
    .join('\n');
  const data = rows
    .map(
      (row, rowIndex) =>
        '    <row index="' +
        (rowIndex + 1) +
        '">\n' +
        columns
          .map((column, index) => {
            const value = row[index];
            if (value === null || value === undefined)
              return `      <cell column="${index + 1}" xsi:nil="true"/>`;
            const content = xmlValue(value),
              type =
                typeof value === 'object'
                  ? 'json'
                  : typeof value === 'bigint'
                    ? 'string'
                    : typeof value;
            const attributes =
              `column="${index + 1}" type="${type}"` + content.encoding;
            return `      <cell ${attributes}>${content.text}</cell>`;
          })
          .join('\n') +
        '\n    </row>',
    )
    .join('\n');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<result ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-inst' +
    'ance">\n  <columns>\n' +
    header +
    '\n  </columns>\n  ' +
    '<rows>\n' +
    data +
    '\n  </rows>\n</result>\n'
  );
}

function excelError(key, params = {}) {
  return Object.assign(new Error(key), { translationKey: key, params });
}
function excelValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return value.toString();
  // Excel keeps only 15 significant decimal digits; preserve large IDs as text.
  if (typeof value === 'number')
    return !Number.isFinite(value) ||
      (Number.isInteger(value) && Math.abs(value) >= 1e15)
      ? String(value)
      : value;
  if (typeof value === 'boolean' || typeof value === 'string') return value;
  return json(value);
}

export async function toExcel(columns, rows, { sheetName = 'Results' } = {}) {
  if (columns.length > 16384 || rows.length > 1048575)
    throw excelError('export.excelSizeLimit');
  const matrix = [
    columns.map((column) => String(column.name)),
    ...rows.map((row) =>
      columns.map((column, index) => excelValue(row[index])),
    ),
  ];
  for (let row = 0; row < matrix.length; row++) {
    for (let column = 0; column < matrix[row].length; column++) {
      if (
        typeof matrix[row][column] === 'string' &&
        matrix[row][column].length > 32767
      )
        throw excelError('export.excelTextLimit', {
          row: row + 1,
          column: column + 1,
        });
      invalidXml.lastIndex = 0;
      if (
        typeof matrix[row][column] === 'string' &&
        invalidXml.test(matrix[row][column])
      )
        throw excelError('export.excelInvalidText', {
          row: row + 1,
          column: column + 1,
        });
    }
  }
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SQLDB';
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.addRows(matrix);
  sheet.columns.forEach((column, index) => {
    column.width = Math.min(
      48,
      Math.max(
        14,
        ...matrix
          .slice(0, 101)
          .map((row) => String(row[index] ?? '').length + 2),
      ),
    );
  });
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF28784B' },
  };
  sheet.getRow(1).height = 23;
  if (columns.length)
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(1, matrix.length), column: columns.length },
    };
  return workbook.xlsx.writeBuffer();
}

export async function createExport(format, columns, rows, options = {}) {
  if (format === 'insert' || format === 'merge')
    return {
      data: sqlExport(format, columns, rows, options),
      type: 'application/sql;charset=utf-8',
      extension: 'sql',
    };
  if (rows.some((r) => r.some(isBlob)))
    rows = rows.map((r) => r.map((v) => (isBlob(v) ? cellText(v) : v)));
  if (format === 'csv')
    return { data: toCsv(columns, rows), type: 'text/csv;charset=utf-8' };
  if (format === 'json')
    return {
      data: toJson(columns, rows),
      type: 'application/json;charset=utf-8',
    };
  if (format === 'xml')
    return {
      data: toXml(columns, rows),
      type: 'application/xml;charset=utf-8',
    };
  if (format === 'xlsx')
    return {
      data: await toExcel(columns, rows, options),
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  throw excelError('export.unsupported');
}
