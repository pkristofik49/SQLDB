import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { adapters, adapterFor } from '../server/adapters.js';
import {
  adapters as clientAdapters,
  adapterFor as clientAdapter,
} from '../client/adapters.js';
import { dialects } from '../client/dialects.js';
import {
  databaseNames,
  capabilities,
  engines,
  endpointFields,
} from '../shared/database-engines.js';

test('registry and client describe the same database engines', () => {
  const keys = Object.keys(adapters).sort();
  assert.deepEqual(keys, Object.keys(clientAdapters).sort());
  assert.deepEqual(keys, Object.keys(dialects).sort());
  assert.deepEqual(keys, Object.keys(databaseNames).sort());
  assert.deepEqual(keys, Object.keys(capabilities).sort());
  for (const key of keys) {
    const adapter = adapterFor(key);
    const client = clientAdapter(key);
    assert.equal(client.engine, engines[key]);
    assert.equal(client.dialect, dialects[key]);
    for (const method of ['ready', 'initialSchema', 'address'])
      assert.equal(typeof client.connection[method], 'function', key);
    assert.equal(typeof client.comparison.schema, 'function', key);
    assert.equal(adapter.capabilities, capabilities[key]);
    assert.equal(
      typeof adapter.changePassword === 'function',
      adapter.capabilities.passwordChange,
    );
    for (const method of [
      'configure',
      'connect',
      'testConnection',
      'generateDefinition',
      'tableIndexes',
      'tableTriggers',
      'exportKey',
      'browseSessions',
    ])
      assert.equal(typeof adapter[method], 'function', key + '.' + method);
  }
  for (const key of ['unknown', '__proto__', 'constructor', ['oracle']]) {
    assert.throws(() => clientAdapter(key));
    assert.throws(() => adapterFor(key));
  }
});

test('probes use only target fields for the selected database', () => {
  const form = {
    host: 'localhost',
    database: 'demo',
    filename: 'test.db',
    username: 'test',
    password: 'secret',
    oracleTnsAlias: 'DEMO',
  };
  for (const type of Object.keys(engines)) {
    const target = endpointFields({ ...form, type });
    assert.ok(!('username' in target));
    assert.ok(!('password' in target));
    assert.ok(clientAdapter(type).connection.ready(target));
  }
  assert.deepEqual(endpointFields({ ...form, type: 'sqlite' }), {
    filename: 'test.db',
  });
  assert.deepEqual(endpointFields({ ...form, type: 'postgres' }), {
    host: 'localhost',
    database: 'demo',
    port: 5432,
  });
  const oracle = endpointFields({ ...form, type: 'oracle' });
  assert.equal(oracle.port, 1521);
  assert.equal(oracle.oracleTnsAlias, 'DEMO');
});

test('adapter contract covers transactions, metadata and DDL', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'sqldb-adapter-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const filename = join(folder, 'sample.db');
  writeFileSync(filename, '');
  const db = await adapters.sqlite.connect({
    type: 'sqlite',
    filename,
    autoCommit: false,
    readOnly: false,
  });
  try {
    await db.execute('CREATE TABLE sample (id INTEGER PRIMARY KEY)');
    await db.commit();
    await db.execute('INSERT INTO sample VALUES (1)');
    assert.ok(db.inTransaction());
    await db.rollback();
    assert.deepEqual((await db.execute('SELECT * FROM sample')).rows, []);
    assert.deepEqual(await db.getSchemas(true), ['main']);
    const [table] = await db.getObjects('main', 'TABLE');
    assert.equal((await db.getMetadata(table)).columns[0].name, 'id');
    assert.match(await db.getDDL(table), /CREATE TABLE sample/);
  } finally {
    await db.disconnect();
  }
});
