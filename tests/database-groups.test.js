import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { connectionTarget } from '../src/workspace.js';
import { databaseFolders } from '../src/connection-tree.js';

const oracle = {
  name: 'Production',
  type: 'oracle',
  host: 'db.test',
  port: 1521,
  database: 'SERVICE',
};
function fixture(context) {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-groups-'));
  const store = createStore(directory);
  context.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, directory };
}

test('named groups validate and preserve identity', (context) => {
  const { store, directory } = fixture(context);
  const group = store.saveGroup({ name: '  Customer A  ' }).group;
  assert.equal(group.name, 'Customer A');
  assert.throws(() => store.saveGroup({ name: 'customer a' }));
  for (const name of ['', ' ', 'x'.repeat(81), 123])
    assert.throws(() => store.saveGroup({ name }));
  const renamed = store.saveGroup({ name: 'Renamed' }, group.id, true).group;
  assert.equal(renamed.id, group.id);
  const reopened = createStore(directory);
  try {
    assert.equal(reopened.listGroups()[0].name, 'Renamed');
  } finally {
    reopened.close();
  }
});

test('moving databases keeps passwords and SQL targets', (context) => {
  const { store } = fixture(context);
  const first = store.saveGroup({ name: 'First' }).group;
  const second = store.saveGroup({ name: 'Second' }).group;
  const database = store.saveDatabase(oracle).database;
  const user = store.saveUser(database.id, { username: 'GATEWAY' }, undefined, {
    savePassword: true,
    password: 'stored-secret',
  });
  const proxy = store.addProxy(user.id, { schema: 'HR' });
  const target = connectionTarget(proxy);
  for (const groupId of [first.id, second.id, null]) {
    const result = store.moveDatabase(database.id, groupId);
    assert.deepEqual(result.affectedIds, []);
    assert.equal(result.database.groupId, groupId);
    assert.equal(store.getPassword(proxy.id), 'stored-secret');
    assert.equal(connectionTarget(store.get(proxy.id)), target);
  }
  const result = store.saveDatabase(
    { ...database, groupId: first.id },
    database.id,
  );
  assert.deepEqual(result.affectedIds, []);
  assert.equal(store.getPassword(proxy.id), 'stored-secret');
  store.saveDatabase({ ...oracle, name: 'Renamed' }, database.id);
  assert.equal(store.listDatabases()[0].groupId, first.id);
  assert.throws(() => store.moveDatabase(database.id, 'missing'));
  assert.equal(store.listDatabases()[0].groupId, first.id);
});

test('removing a group keeps its databases and users', (context) => {
  const { store } = fixture(context);
  const group = store.saveGroup({ name: 'Production' }).group;
  const database = store.saveDatabase({
    ...oracle,
    groupId: group.id,
  }).database;
  const user = store.saveUser(database.id, { username: 'GATEWAY' }, undefined, {
    savePassword: true,
    password: 'secret',
  });
  const proxy = store.addProxy(user.id, { schema: 'HR' });
  const result = store.removeGroup(group.id);
  assert.deepEqual(result.affectedIds, []);
  assert.equal(store.listGroups().length, 0);
  assert.equal(store.listDatabases()[0].groupId, null);
  assert.equal(store.getPassword(proxy.id), 'secret');
  assert.ok(store.get(user.id));
});

test('folder API does not disconnect live profiles', async (context) => {
  const { store } = fixture(context);
  const closed = [];
  const database = store.saveDatabase(oracle).database;
  store.saveUser(database.id, { username: 'USER' });
  const server = createApp(
    store,
    { closeProfile: (id) => closed.push(id) },
    { serveStatic: false },
  ).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function request(path, method, body) {
      const response = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: response.status, data: await response.json() };
    }
    const created = await request('/database-groups', 'POST', { name: 'Work' });
    assert.equal(created.status, 201);
    const id = created.data.group.id;
    await request(`/databases/${database.id}/group`, 'PATCH', { groupId: id });
    await request(`/database-groups/${id}`, 'PUT', { name: 'Renamed' });
    await request(`/database-groups/${id}`, 'DELETE', {});
    assert.deepEqual(closed, []);
    const invalid = await request(`/databases/${database.id}/group`, 'PATCH', {
      groupId: 'missing',
    });
    assert.equal(invalid.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('folder tree keeps empty groups and unassigned databases', () => {
  const tree = databaseFolders(
    [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ],
    [
      { id: 'one', groupId: 'a' },
      { id: 'two' },
      { id: 'three', groupId: 'missing' },
    ],
  );
  assert.deepEqual(
    tree.map((group) => group.databases.map((item) => item.id)),
    [['one'], [], ['two', 'three']],
  );
});
