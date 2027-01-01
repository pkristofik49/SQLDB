import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createExport } from '../client/exports.js';
import { inferTable, sqlExport, targetName } from '../client/sql-export.js';
import { displayCell } from '../client/result-cell.js';
import { exportKey } from '../server/export-key.js';
import { defaultGrid, validGrid } from '../shared/grid.js';

test('SQL export recognizes direct column projections', () => {
  assert.deepEqual(
    inferTable(
      'SELECT t.id AS x, t.v FROM "App".abc t ' + 'WHERE t.id>0 ORDER BY 1',
      'oracle',
    ),
    {
      schema: 'App',
      name: 'ABC',
      names: ['ID', 'V'],
    },
  );
  for (const sql of [
    'select id+1 as id from t',
    'select * from a join b on a.id=b.id',
    'select id from a,b',
    'select * from a union select * from b',
    'select a as id, 42 from t',
  ])
    assert.equal(inferTable(sql, 'oracle'), undefined);
  assert.equal(targetName('t; drop table t', 'postgres'), undefined);
});

test('SQLite inserts and composite-key upserts execute', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('create table t(a int, b text, c blob, d text,primary key(a,b))');
    const engine = 'sqlite';
    const table = inferTable('select * from t', engine);
    const keys = await exportKey(
      (sql, args) => db.prepare(sql).all(...args),
      engine,
      table,
    );
    assert.deepEqual(keys, ['a', 'b']);
    const columns = db.prepare('select * from t').columns();
    const rows = [[1, "O'Hara", { $sqldbBlob: '00FF' }, null]];
    const opts = { engine, table, keys };
    const insert = await createExport('insert', columns, rows, opts);
    assert.equal(insert.extension, 'sql');
    db.exec(insert.data);
    assert.equal(db.prepare('select hex(c) x from t').get().x, '00FF');
    rows[0][3] = 'Český text';
    db.exec(sqlExport('merge', columns, rows, opts));
    assert.deepEqual(
      db
        .prepare('select d from t')
        .all()
        .map((r) => r.d),
      ['Český text'],
    );
    assert.throws(
      () => sqlExport('merge', columns.slice(1), rows, opts),
      /noKey/,
    );
    assert.throws(
      () => sqlExport('merge', columns, rows, { ...opts, keys: [] }),
      /noKey/,
    );
  } finally {
    db.close();
  }
});

test('Oracle and Postgres MERGE guard the PK and escape values', () => {
  const columns = [
    { name: 'ID', type: 'NUMBER' },
    { name: 'Title', type: 'VARCHAR2' },
    { name: 'DT', type: 'DATE' },
  ];
  for (const engine of ['oracle', 'postgres']) {
    const table = inferTable('SELECT * FROM "Owner"."Item"', engine);
    const data = sqlExport(
      'merge',
      columns,
      [[42, "O'Hara", '2026-01-03 04:05:06']],
      { engine, table, keys: ['ID'] },
    );
    assert.match(data, /MERGE INTO "Owner"\."Item" t/);
    assert.match(data, /ON \(t\."ID" = 42\)/);
    assert.match(data, /UPDATE SET "Title" = 'O''Hara'/);
    assert.match(data, /WHEN NOT MATCHED THEN INSERT/);
    if (engine === 'oracle')
      assert.match(data, /TO_DATE\('2026-01-03 04:05:06'/);
  }
});

test('a PostgreSQL DATE retains its local calendar day in SQL', () => {
  const midnight = new Date(2026, 11, 31).toISOString();
  const sql = sqlExport(
    'insert',
    [{ name: 'day', type: '1082' }],
    [[midnight]],
    { engine: 'postgres', table: { name: 'dates' } },
  );
  assert.match(sql, /DATE '2026-12-31'/);
});

test('long Oracle BLOBs use complete chunks in a PL/SQL block', () => {
  const blob = 'FF'.repeat(4200);
  const data = sqlExport(
    'insert',
    [{ name: 'CONTENT', type: 'BLOB' }],
    [[{ $sqldbBlob: blob }]],
    { engine: 'oracle', table: { name: 'DOCUMENTS' } },
  );
  assert.match(data, /^DECLARE/);
  const chunks = [...data.matchAll(/HEXTORAW\('([A-F0-9]+)'\)/g)];
  assert.equal(chunks.length, 3);
  assert.equal(chunks.map((part) => part[1]).join(''), blob);
  assert.match(data, /DBMS_LOB.FREETEMPORARY/);
});

test('DATE/NULL/LOB presentation is independent from stored values', () => {
  const date = { type: 'DATE' },
    clob = { type: 'CLOB' };
  assert.equal(displayCell('2026-12-31 16:00:15', date), '31.12.2026 16:00:15');
  assert.equal(
    displayCell('2026-12-31', date, { dateFormat: 'YYYY-MM-DD' }),
    '2026-12-31',
  );
  assert.equal(displayCell('2026-12-31', { type: 'TEXT' }), '2026-12-31');
  assert.equal(displayCell(null, date, { showNull: false }), '');
  assert.equal(displayCell(null, date), 'NULL');
  assert.equal(displayCell('a😀bc', clob, { lobLength: 2 }), 'a😀…');
  assert.equal(displayCell('plain', clob, { showLob: false }), '...');
  assert.equal(displayCell({ $sqldbBlob: '0123' }, { type: '17' }), '0123');
  for (const bad of [
    { lobLength: 0 },
    { dateFormat: 'guess' },
    { showNull: 'no' },
  ])
    assert.equal(validGrid({ ...defaultGrid, ...bad }), false);
});
