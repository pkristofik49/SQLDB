import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import pg from 'pg';
import oracledb from 'oracledb';
import { createStore } from '../server/store.js';
import { createSessions } from '../server/sessions.js';
import { createApp } from '../server/app.js';
import { connectAdapter } from '../server/adapters.js';

let directory, store, sessions, server, base, session;
const sql =
  'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 ' +
  'FROM n WHERE i<25025) SELECT i, i AS duplicate FROM n ORDER BY i';
async function request(path, body) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
before(async () => {
  directory = mkdtempSync(join(tmpdir(), 'sqldb-export-'));
  const filename = join(directory, 'source.sqlite');
  const db = new DatabaseSync(filename);
  db.exec('CREATE TABLE writes(id INTEGER);');
  db.close();
  store = createStore(directory);
  const source = store.save({
    name: 'Source',
    type: 'sqlite',
    filename,
    readOnly: false,
  });
  sessions = createSessions();
  server = createApp(store, sessions, { serveStatic: false }).listen(
    0,
    '127.0.0.1',
  );
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
  session = (await request(`/connections/${source.id}/connect`, {})).data
    .sessionId;
});
after(async () => {
  await sessions.shutdown();
  await new Promise((resolve) => server.close(resolve));
  store.close();
  rmSync(directory, { recursive: true, force: true });
});

test('full export exceeds both preview and 10000-row limits', async () => {
  const preview = await request(`/sessions/${session}/query`, { sql });
  assert.equal(preview.data.rows.length, 1000);
  assert.equal(preview.data.truncated, true);
  const result = await request(`/sessions/${session}/export`, { sql });
  assert.equal(result.status, 200);
  assert.equal(result.data.truncated, false);
  assert.equal(result.data.rows.length, 25025);
  assert.deepEqual(result.data.rows.at(-1), [25025, 25025]);
  assert.equal(result.data.rowCount, 25025);
  assert.equal(store.history()[0].rowCount, 25025);
  const activity = sessions.getActivity(session).history({ limit: 100 });
  assert.ok(activity.entries.some((entry) => entry.sql === sql));
});

test('export rejects writes and restores writable SQLite', async () => {
  for (const statement of [
    'INSERT INTO writes VALUES (1) RETURNING id',
    'DELETE FROM writes RETURNING id',
    'DROP TABLE writes',
  ]) {
    const result = await request(`/sessions/${session}/export`, {
      sql: statement,
    });
    assert.equal(result.status, 400);
  }
  const count = await request(`/sessions/${session}/query`, {
    sql: 'SELECT count(*) FROM writes',
  });
  assert.deepEqual(count.data.rows, [[0]]);
  const insert = await request(`/sessions/${session}/query`, {
    sql: 'INSERT INTO writes VALUES (2)',
  });
  assert.equal(insert.status, 200);
  assert.equal(insert.data.rowCount, 1);
});

test('empty metadata and SQL limits survive export', async () => {
  const empty = await request(`/sessions/${session}/export`, {
    sql: 'SELECT id FROM writes WHERE 1=0',
  });
  assert.equal(empty.data.columns[0].name, 'id');
  assert.deepEqual(empty.data.rows, []);
  const limited = await request(`/sessions/${session}/export`, {
    sql: sql + ' LIMIT 5',
  });
  assert.equal(limited.data.rows.length, 5);
  assert.equal(limited.data.truncated, false);
  assert.equal(
    (await request('/sessions/missing/export', { sql })).status,
    410,
  );
});

test('Oracle exports all batches and closes cursor', async (context) => {
  const calls = [];
  let offset = 0;
  const db = {
    async getStatementInfo() {
      return { statementType: oracledb.STMT_TYPE_SELECT };
    },
    async execute(text, binds, options) {
      calls.push(text);
      if (text === 'SET TRANSACTION READ ONLY') return {};
      assert.equal(options.autoCommit, false);
      return {
        metaData: [{ name: 'ID', dbTypeName: 'NUMBER' }],
        resultSet: {
          async getRows(size) {
            assert.equal(size, 1000);
            const rows = Array.from(
              { length: Math.min(size, 2505 - offset) },
              (_, index) => [offset + index + 1],
            );
            offset += rows.length;
            return rows;
          },
          async close() {
            calls.push('CLOSE');
          },
        },
      };
    },
    async rollback() {
      calls.push('ROLLBACK');
    },
    async close() {},
  };
  context.mock.method(oracledb, 'getConnection', async () => db);
  const adapter = await connectAdapter(
    {
      type: 'oracle',
      readOnly: false,
      host: 'test',
      port: 1521,
      database: 'service',
      username: 'APP',
    },
    '',
  );
  const result = await adapter.exportRows('SELECT ID FROM source;');
  assert.equal(result.rows.length, 2505);
  assert.deepEqual(result.rows.at(-1), [2505]);
  assert.equal(result.truncated, false);
  assert.deepEqual(calls, [
    'SET TRANSACTION READ ONLY',
    'SELECT ID FROM source',
    'CLOSE',
    'ROLLBACK',
  ]);
  await adapter.close();
});

test('Postgres exports all rows in read-only mode', async (context) => {
  const calls = [];
  class Client extends EventEmitter {
    async connect() {}
    async end() {}
    query(query) {
      if (typeof query === 'string') {
        calls.push(query);
        return Promise.resolve({});
      }
      calls.push(query.text);
      queueMicrotask(() => {
        for (let index = 1; index <= 12005; index++) query.emit('row', [index]);
        query.emit('end', {
          fields: [{ name: 'id', dataTypeID: 23 }],
          rowCount: 12005,
        });
      });
    }
  }
  context.mock.method(pg, 'Client', function () {
    return new Client();
  });
  const adapter = await connectAdapter(
    { type: 'postgres', readOnly: false },
    '',
  );
  const result = await adapter.exportRows('SELECT id FROM source');
  assert.equal(result.rows.length, 12005);
  assert.deepEqual(result.rows.at(-1), [12005]);
  assert.equal(result.truncated, false);
  assert.deepEqual(calls, [
    'BEGIN READ ONLY',
    'SELECT id FROM source',
    'ROLLBACK',
  ]);
  await adapter.close();
});

test('Postgres export preserves an existing transaction', async (context) => {
  const calls = [];
  class Client extends EventEmitter {
    async connect() {}
    async end() {}
    async query(sql) {
      calls.push(sql);
      this.emit('notice', { code: '25001' });
    }
  }
  context.mock.method(pg, 'Client', function () {
    return new Client();
  });
  const adapter = await connectAdapter(
    { type: 'postgres', readOnly: false },
    '',
  );
  await assert.rejects(
    () => adapter.exportRows('DELETE FROM source'),
    /COMMIT/,
  );
  assert.deepEqual(calls, ['BEGIN READ ONLY']);
  await adapter.close();
});
