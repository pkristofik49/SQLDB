import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createExport, toJson, toXml, toExcel } from '../client/exports.js';

const columns = [
  { name: 'id', type: 'INTEGER' },
  { name: 'name & "text"', type: 'TEXT' },
  { name: 'id', type: 'TEXT' },
  { name: 'active', type: 'BOOLEAN' },
  { name: 'details', type: 'JSON' },
];
const rows = [
  [
    1,
    'Příliš <žluťoučký> & "text"',
    '9223372036854775807',
    true,
    { city: 'Brno', values: [1, null] },
  ],
  [2, '', null, false, null],
];

test(
  'JSON preserves column order, duplicate names, ' +
    'native values and empty-result ' +
    'metadata',
  () => {
    assert.deepEqual(JSON.parse(toJson(columns, rows)), { columns, rows });
    assert.deepEqual(JSON.parse(toJson(columns, [])), { columns, rows: [] });
    assert.equal(
      JSON.parse(toJson([{ name: 'large' }], [[9223372036854775807n]]))
        .rows[0][0],
      '9223372036854775807',
    );
  },
);

test(
  'XML uses stable indexed cells, escapes metadata ' +
    'and distinguishes null from empty ' +
    'text',
  () => {
    const xml = toXml(columns, rows);
    assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
    assert.ok(xml.includes('name="name &amp; &quot;text&quot;"'));
    assert.ok(xml.includes('Příliš &lt;žluťoučký&gt; &amp; &quot;text&quot;'));
    assert.ok(xml.includes('<cell column="3" xsi:nil="true"/>'));
    assert.ok(xml.includes('<cell column="2" type="string"></cell>'));
    assert.ok(xml.includes('<cell column="4" type="boolean">false</cell>'));
    assert.equal((xml.match(/<column index=/g) || []).length, 5);
    assert.ok(toXml(columns, []).includes('<columns>'));
  },
);

test(
  'XML encodes characters forbidden by XML 1.0 as ' +
    'escaped JSON without losing their ' +
    'value',
  () => {
    const xml = toXml(
      [{ name: 'control\u0001', type: 'TEXT' }],
      [['null\u0000char'], ['forbidden\ufffechar'], ['unpaired\ud800']],
    );
    assert.match(xml, /nameEncoding="json"/);
    assert.match(xml, /encoding="json"/);
    assert.ok(!xml.includes('\u0000'));
    assert.ok(!xml.includes('\u0001'));
    assert.ok(!xml.includes('\ufffe'));
    assert.ok(!xml.includes('\ud800'));
    assert.ok(xml.includes('\\u0000'));
    assert.ok(xml.includes('\\ufffe'));
    assert.ok(xml.includes('\\ud800'));
  },
);

test(
  'XLSX round trip retains numeric, boolean and ' +
    'text cells and never treats strings as ' +
    'formulas',
  async () => {
    const extra = [
      ...columns,
      { name: 'formula', type: 'TEXT' },
      { name: 'large number', type: 'NUMBER' },
    ];
    const workbook = new ExcelJS.Workbook();
    const buffer = await toExcel(
      extra,
      rows.map((row, index) => [
        ...row,
        index === 0 ? '=SUM(A1:A5)' : '+123',
        9007199254740991,
      ]),
      { sheetName: 'Výsledky' },
    );
    assert.equal(new Uint8Array(buffer)[0], 0x50);
    assert.equal(new Uint8Array(buffer)[1], 0x4b);
    await workbook.xlsx.load(buffer);
    const sheet = workbook.getWorksheet('Výsledky');
    assert.equal(sheet.getCell('A2').value, 1);
    assert.equal(sheet.getCell('B2').value, rows[0][1]);
    assert.equal(sheet.getCell('C2').value, '9223372036854775807');
    assert.equal(sheet.getCell('D2').value, true);
    assert.equal(sheet.getCell('D3').value, false);
    assert.equal(sheet.getCell('C3').value, null);
    assert.equal(sheet.getCell('B3').value, '');
    assert.equal(sheet.getCell('F2').value, '=SUM(A1:A5)');
    assert.equal(sheet.getCell('F2').type, ExcelJS.ValueType.String);
    assert.equal(sheet.getCell('F3').value, '+123');
    assert.equal(sheet.getCell('G2').value, '9007199254740991');
    assert.deepEqual(JSON.parse(sheet.getCell('E2').value), rows[0][4]);
    assert.equal(sheet.getCell('A1').value, 'id');
    assert.equal(sheet.getCell('C1').value, 'id');
    assert.equal(sheet.views[0].ySplit, 1);
    assert.equal(sheet.autoFilter, 'A1:G3');
  },
);

test(
  'XLSX supports a header-only result and reports ' +
    'Excel limits instead of truncating ' +
    'values',
  async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await toExcel(columns, []));
    assert.equal(workbook.getWorksheet(1).rowCount, 1);
    await assert.rejects(
      toExcel([{ name: 'text' }], [['x'.repeat(32768)]]),
      (error) =>
        error.translationKey === 'export.excelTextLimit' &&
        error.params.row === 2 &&
        error.params.column === 1,
    );
    await assert.rejects(
      toExcel(
        Array.from({ length: 16385 }, () => ({ name: 'x' })),
        [],
      ),
      (error) => error.translationKey === 'export.excelSizeLimit',
    );
    await assert.rejects(
      toExcel([{ name: 'text' }], [['null\u0000char']]),
      (error) =>
        error.translationKey === 'export.excelInvalidText' &&
        error.params.row === 2 &&
        error.params.column === 1,
    );
  },
);

test(
  'export dispatch preserves CSV behavior and sets ' +
    'the correct MIME ' +
    'types',
  async () => {
    const csv = await createExport('csv', columns, rows);
    assert.equal(csv.type, 'text/csv;charset=utf-8');
    assert.ok(csv.data.startsWith('\uFEFF'));
    assert.equal(
      (await createExport('json', columns, rows)).type,
      'application/json;charset=utf-8',
    );
    assert.equal(
      (await createExport('xml', columns, rows)).type,
      'application/xml;charset=utf-8',
    );
    await assert.rejects(
      createExport('unknown', columns, rows),
      (error) => error.translationKey === 'export.unsupported',
    );
  },
);
