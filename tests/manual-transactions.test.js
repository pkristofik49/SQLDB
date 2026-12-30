import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { connectAdapter } from '../server/adapters.js';

test('SQLite manual writes are visible only after commit', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sqldb-manual-'));
  const filename = join(dir, 'tx.sqlite');
  const observer = new DatabaseSync(filename);
  observer.exec('CREATE TABLE t(id INTEGER PRIMARY KEY)');
  const events = [];
  const profile = {
    type: 'sqlite',
    filename,
    readOnly: false,
    autoCommit: false,
  };
  const db = await connectAdapter(profile, '', (e) => events.push(e));
  t.after(() => {
    observer.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const count = () => observer.prepare('SELECT count(*) n FROM t').get().n;
  try {
    await db.objects();
    await db.execute('SELECT * FROM t');
    assert.ok(!events.some((e) => e.sql === 'BEGIN'));
    await db.execute('-- write\nINSERT INTO t VALUES (1)');
    await db.execute('INSERT INTO t VALUES (2) RETURNING id');
    await db.objects();
    assert.equal(count(), 0);
    assert.deepEqual((await db.execute('SELECT * FROM t')).rows, [[1], [2]]);
    assert.equal(
      events.filter((e) => e.sql === 'BEGIN' && e.state === 'success').length,
      1,
    );
    await db.execute('ROLLBACK');
    assert.equal(count(), 0);
    await db.execute('INSERT INTO t VALUES (3)');
    await db.execute('COMMIT;');
    assert.equal(count(), 1);
    await db.execute('/* explicit */ BEGIN IMMEDIATE');
    await db.execute('SAVEPOINT s');
    await db.execute('DELETE FROM t');
    await db.execute('ROLLBACK TO s');
    await db.execute('COMMIT');
    await db.execute('DELETE FROM t');
  } finally {
    await db.close();
  }
  assert.equal(count(), 1);
  const automatic = await connectAdapter({ ...profile, autoCommit: true }, '');
  try {
    await automatic.execute('DELETE FROM t');
    assert.equal(count(), 0);
  } finally {
    await automatic.close();
  }
});

test('Postgres manual mode respects explicit transactions', async (t) => {
  const sql = [];
  let status = 'I';
  const client = {
    on() {},
    async connect() {},
    async end() {},
    getTransactionStatus: () => status,
    query(q) {
      const text = typeof q === 'string' ? q : q.text;
      sql.push(text);
      if (text.startsWith('BEGIN') || text.startsWith('START')) status = 'T';
      if (text === 'COMMIT' || text === 'ROLLBACK') status = 'I';
      if (typeof q !== 'string') q.emit('end', { fields: [], rowCount: 1 });
    },
  };
  t.mock.method(pg, 'Client', function () {
    return client;
  });
  const db = await connectAdapter(
    { type: 'postgres', readOnly: false, autoCommit: false },
    '',
  );
  await db.objects();
  assert.equal(sql.length, 1);
  sql.length = 0;
  await db.execute('INSERT INTO t VALUES (1)');
  await db.execute('DELETE FROM t');
  await db.execute('COMMIT');
  await db.execute('START TRANSACTION');
  await db.execute('SELECT 1');
  status = 'E';
  await assert.rejects(db.exportRows('SELECT 1'), /COMMIT/);
  await db.execute('ROLLBACK');
  await db.execute('SELECT 2');
  await db.close();
  assert.deepEqual(sql, [
    'BEGIN',
    'INSERT INTO t VALUES (1)',
    'DELETE FROM t',
    'COMMIT',
    'START TRANSACTION',
    'SELECT 1',
    'ROLLBACK',
    'BEGIN',
    'SELECT 2',
  ]);
});
