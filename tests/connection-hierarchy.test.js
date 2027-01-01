import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createStore, validateProfile } from '../server/store.js';
import { createApp } from '../server/app.js';
import { connectOracle } from '../server/oracle/connection.js';
import { connectionTarget } from '../client/workspace.js';

const database = {
  name: 'Production',
  type: 'oracle',
  host: 'db.test',
  port: 1521,
  database: 'SERVICE',
  oracleMode: 'thin',
};
function fixture(context) {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-hierarchy-'));
  const store = createStore(directory);
  context.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, directory };
}
test('cloning gives accounts, proxies and passwords independent IDs', (t) => {
  const { store } = fixture(t);
  const source = store.saveDatabase(database).database;
  const account = store.saveUser(
    source.id,
    { name: 'Gateway', username: 'GW', readOnly: false, autoCommit: true },
    undefined,
    { savePassword: true, password: 'sample-password' },
  );
  store.addProxies(account.id, { schemas: ['HR', 'SALES'] });
  store.saveUser(source.id, { username: 'GUEST', readOnly: true });
  const clone = { ...source, cloneFrom: source.id, name: 'Copy' };
  const { database: copy } = store.saveDatabase(clone);
  const users = (id) => store.listDatabases().find((d) => d.id === id).users;
  const [gateway, guest] = users(copy.id);
  assert.notEqual(gateway.id, account.id);
  assert.equal(gateway.userLabel, 'Gateway');
  assert.equal(gateway.readOnly, false);
  assert.equal(gateway.autoCommit, true);
  assert.equal(guest.readOnly, true);
  assert.equal(guest.hasSavedPassword, false);
  assert.equal(store.getPassword(gateway.id), 'sample-password');
  assert.deepEqual(
    gateway.proxies.map((p) => p.proxySchema),
    ['HR', 'SALES'],
  );
  for (const proxy of gateway.proxies) {
    assert.equal(proxy.parentUserId, gateway.id);
    assert.equal(proxy.databaseId, copy.id);
    assert.equal(store.getPassword(proxy.id), 'sample-password');
  }
  const changed = store.saveDatabase({
    ...clone,
    name: 'Remote',
    host: 'different.test',
  }).database;
  const [remote] = users(changed.id);
  assert.equal(remote.proxies.length, 2);
  assert.equal(store.getPassword(remote.id), undefined);
  store.saveSetting('clonePasswordsOnTargetChange', true);
  const trusted = store.saveDatabase({
    ...clone,
    name: 'Trusted',
    host: 'trusted.test',
  }).database;
  const [copied, unsaved] = users(trusted.id);
  assert.equal(store.getPassword(copied.id), 'sample-password');
  assert.equal(copied.proxies.length, 2);
  assert.equal(store.getPassword(copied.proxies[0].id), 'sample-password');
  assert.equal(unsaved.hasSavedPassword, false);
  assert.equal(store.getPassword(remote.id), undefined);
  store.removeDatabase(source.id);
  assert.equal(store.getPassword(gateway.proxies[0].id), 'sample-password');
  assert.throws(() => store.saveDatabase({ ...clone, name: 'Gone' }), {
    status: 404,
  });
});

test('credential errors roll back the entire clone', (t) => {
  const { store, directory } = fixture(t);
  const source = store.saveDatabase(database).database;
  store.saveUser(source.id, { username: 'FIRST' });
  store.saveUser(source.id, { username: 'SECOND' }, undefined, {
    savePassword: true,
    password: 'test',
  });
  const before = store.listDatabases();
  writeFileSync(join(directory, 'credentials.key'), 'invalid');
  assert.throws(
    () =>
      store.saveDatabase({
        ...source,
        cloneFrom: source.id,
        name: 'Copy',
      }),
    /credentials.key/,
  );
  assert.deepEqual(store.listDatabases(), before);
  assert.equal(store.list().length, 2);
});

test('SQLite clones reuse access settings without an extra account', (t) => {
  const { store, directory } = fixture(t);
  const source = store.saveDatabase({
    type: 'sqlite',
    filename: join(directory, 'one.db'),
    name: 'First',
  }).database;
  store.saveUser(source.id, { name: 'Local', readOnly: true });
  const { database: copy } = store.saveDatabase({
    ...source,
    cloneFrom: source.id,
    name: 'Second',
    createFile: true,
    filename: join(directory, 'two.db'),
  });
  const users = store.list().filter((user) => user.databaseId === copy.id);
  assert.equal(users.length, 1);
  assert.equal(users[0].userLabel, 'Local');
  assert.equal(users[0].readOnly, true);
});

test('a saved database keeps its engine even without users', (t) => {
  const { store } = fixture(t);
  const { database: saved } = store.saveDatabase(database);
  assert.throws(() =>
    store.saveDatabase({ ...saved, type: 'postgres' }, saved.id),
  );
  assert.equal(store.listDatabases()[0].type, 'oracle');
  store.saveDatabase({ ...saved, name: 'Updated' }, saved.id);
  assert.equal(store.listDatabases()[0].name, 'Updated');
});
test('active databases can change defaults without editing users', (t) => {
  const { store } = fixture(t);
  const { database: db } = store.saveDatabase(database);
  const old = store.saveUser(db.id, { username: 'OLD', readOnly: true });
  const userDefaults = { readOnly: false, autoCommit: true };
  const update = store.saveDatabase({ ...db, userDefaults }, db.id, true);
  assert.deepEqual(update.affectedIds, []);
  const fresh = store.saveUser(db.id, { username: 'NEW' });
  assert.equal(fresh.readOnly, false);
  assert.equal(fresh.autoCommit, true);
  const edited = store.saveUser(db.id, { username: 'OLD' }, old.id);
  assert.equal(edited.readOnly, true);
  store.saveDatabase({ ...db, userDefaults: null }, db.id, true);
  assert.equal(store.saveUser(db.id, { username: 'LAST' }).readOnly, true);
});
test('active databases allow labels but lock technical fields', (t) => {
  const { store } = fixture(t);
  for (const type of ['oracle', 'postgres', 'sqlite']) {
    const { database: db } = store.saveDatabase({
      ...database,
      type,
      filename: 'test.sqlite',
    });
    const name = 'Updated ' + type;
    const saved = store.saveDatabase({ ...db, name }, db.id, true);
    assert.deepEqual(saved.affectedIds, []);
    const changes =
      type === 'sqlite'
        ? [{ filename: 'other.sqlite' }]
        : [
            { host: 'other.test' },
            { port: 9000 },
            { database: 'OTHER' },
            { ssl: true },
          ];
    if (type === 'oracle')
      changes.push(
        { oracleMode: 'thick' },
        { oracleClientLibDir: 'other' },
        { oracleConnectionType: 'tns', oracleTnsAlias: 'TEST' },
      );
    for (const change of changes)
      assert.throws(
        () => store.saveDatabase({ ...db, ...change }, db.id, true),
        { status: 409 },
      );
    assert.equal(store.listDatabases().find((d) => d.id === db.id).name, name);
  }
});
test('SQLite creation saves a real file and one access only once', (t) => {
  const { directory, store } = fixture(t);
  const filename = join(directory, 'Prázdná DB.sqlite');
  const input = { name: 'Local', type: 'sqlite', filename, createFile: true };
  const { database } = store.saveDatabase(input);
  const [user] = store.list();
  assert.equal(user.databaseId, database.id);
  assert.equal(user.readOnly, true);
  assert.equal(user.filename, filename);
  assert.equal(user.createFile, undefined);
  assert.equal(database.createFile, undefined);
  const bytes = readFileSync(filename);
  assert.equal(bytes.subarray(0, 15).toString(), 'SQLite format 3');
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    assert.deepEqual(db.prepare('SELECT * FROM sqlite_schema').all(), []);
  } finally {
    db.close();
  }
  assert.throws(() => store.saveDatabase(input), { status: 409 });
  const another = join(directory, 'edit.db');
  assert.throws(() =>
    store.saveDatabase({ ...input, filename: another }, database.id),
  );
  assert.equal(store.listDatabases().length, 1);
  assert.equal(store.list().length, 1);
  assert.equal(existsSync(another), false);
  store.removeDatabase(database.id);
  assert.deepEqual(readFileSync(filename), bytes);
});

test('SQLite creation never overwrites files or saves broken profiles', (t) => {
  const { directory, store } = fixture(t);
  const filename = join(directory, 'existing.db');
  const input = { name: 'Local', type: 'sqlite', createFile: true };
  writeFileSync(filename, 'original');
  assert.throws(() => store.saveDatabase({ ...input, filename }), {
    status: 409,
  });
  assert.equal(readFileSync(filename, 'utf8'), 'original');
  for (const path of [
    'relative.sqlite',
    join(directory, 'missing', 'db.sqlite'),
    directory,
  ]) {
    assert.throws(() => store.saveDatabase({ ...input, filename: path }));
  }
  assert.equal(store.listDatabases().length, 0);
  assert.equal(store.list().length, 0);
  const missing = join(directory, 'no-create.sqlite');
  store.saveDatabase({ ...input, filename: missing, createFile: false });
  assert.equal(existsSync(missing), false);
  assert.equal(store.list().length, 0);
});

test('legacy grouping preserves IDs, worksheet targets and secrets', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-migration-'));
  let store = createStore(directory);
  try {
    const first = store.save(
      validateProfile({ ...database, username: 'ONE' }),
      { savePassword: true, password: 'legacy-secret' },
    );
    const second = store.save(
      validateProfile({ ...database, username: 'TWO' }),
    );
    const key = readFileSync(join(directory, 'credentials.key'));
    store.close();
    const raw = new DatabaseSync(join(directory, 'sqldb.sqlite'));
    raw.exec('DROP TABLE databases');
    for (const row of raw.prepare('SELECT id,profile FROM connections').all()) {
      const profile = JSON.parse(row.profile);
      delete profile.databaseId;
      raw
        .prepare('UPDATE connections SET profile=? WHERE id=?')
        .run(JSON.stringify(profile), row.id);
    }
    raw.close();
    store = createStore(directory);
    assert.equal(store.listDatabases().length, 1);
    assert.deepEqual(
      store.listDatabases()[0].users.map((item) => item.id),
      [first.id, second.id],
    );
    assert.equal(store.getPassword(first.id), 'legacy-secret');
    assert.deepEqual(readFileSync(join(directory, 'credentials.key')), key);
    assert.equal(
      connectionTarget(store.get(first.id)),
      connectionTarget(first),
    );
    assert.ok(!JSON.stringify(store.listDatabases()).includes('legacy-secret'));
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('proxy schemas inherit database and credentials', async (context) => {
  const { store, directory } = fixture(context);
  const db = store.saveDatabase(database).database;
  assert.equal(store.listDatabases()[0].users.length, 0);
  const user = store.saveUser(
    db.id,
    { username: 'GATEWAY', name: 'Gateway', readOnly: false, autoCommit: true },
    undefined,
    { savePassword: true, password: 'parent-secret' },
  );
  const second = store.saveUser(db.id, { username: 'READER', name: 'Reader' });
  const proxies = store.addProxies(user.id, { schemas: ['HR', 'SALES'] });
  assert.equal(store.listDatabases()[0].users.length, 2);
  const opened = [];
  for (const proxy of proxies) {
    assert.equal(proxy.readOnly, false);
    assert.equal(proxy.autoCommit, true);
    assert.equal(proxy.hasSavedPassword, true);
    await connectOracle(proxy, store.getPassword(proxy.id), {
      async getConnection(options) {
        opened.push(options);
        return {};
      },
    });
  }
  assert.deepEqual(
    opened.map((item) => item.user),
    ['GATEWAY[HR]', 'GATEWAY[SALES]'],
  );
  assert.ok(opened.every((item) => item.password === 'parent-secret'));
  const raw = new DatabaseSync(join(directory, 'sqldb.sqlite'));
  assert.equal(raw.prepare('SELECT count(*) AS n FROM credentials').get().n, 1);
  raw.close();
  store.saveCredentials(proxies[0].id, {
    savePassword: true,
    password: 'replacement',
  });
  assert.equal(store.getPassword(user.id), 'replacement');
  assert.equal(store.getPassword(proxies[1].id), 'replacement');
  const oldTarget = connectionTarget(proxies[0]);
  store.saveUser(db.id, { username: 'NEW_GATEWAY', name: 'Renamed' }, user.id);
  assert.equal(store.get(proxies[0].id).username, 'NEW_GATEWAY');
  assert.notEqual(connectionTarget(store.get(proxies[0].id)), oldTarget);
  assert.equal(store.getPassword(proxies[1].id), undefined);
  assert.equal(store.get(second.id).username, 'READER');
});

test('endpoint changes isolate users and clear secrets', (context) => {
  const { store } = fixture(context);
  const db = store.saveDatabase(database).database;
  const other = store.saveDatabase({
    ...database,
    name: 'Other',
    host: 'other.test',
  }).database;
  const user = store.saveUser(db.id, { username: 'GATEWAY' }, undefined, {
    savePassword: true,
    password: 'saved',
  });
  const proxy = store.addProxy(user.id, { schema: 'HR' });
  const unrelated = store.saveUser(other.id, { username: 'OTHER' }, undefined, {
    savePassword: true,
    password: 'other-secret',
  });
  store.saveDatabase({ ...db, name: 'Renamed' }, db.id);
  assert.equal(store.getPassword(proxy.id), 'saved');
  const result = store.saveDatabase({ ...db, host: 'new.test' }, db.id);
  assert.deepEqual(new Set(result.affectedIds), new Set([user.id, proxy.id]));
  assert.equal(store.get(proxy.id).host, 'new.test');
  assert.equal(store.get(user.id).hasSavedPassword, false);
  assert.equal(store.get(proxy.id).hasSavedPassword, false);
  assert.equal(store.getPassword(unrelated.id), 'other-secret');
  assert.throws(() => store.saveDatabase({ ...db, type: 'postgres' }, db.id));
  assert.throws(() => store.saveUser(other.id, { username: 'X' }, user.id));
  store.removeDatabase(db.id);
  assert.equal(store.get(user.id), null);
  assert.equal(store.get(proxy.id), null);
  assert.ok(store.get(unrelated.id));
});

test('proxy lists validate and cascade by parent', (context) => {
  const { store } = fixture(context);
  const db = store.saveDatabase(database).database;
  const user = store.saveUser(db.id, { username: 'GATEWAY' });
  const second = store.saveUser(db.id, { username: 'SECOND' });
  const proxy = store.addProxy(user.id, { schema: 'HR' });
  const sibling = store.addProxy(second.id, { schema: 'HR' });
  for (const schemas of [['SALES', 'HR'], ['SALES', 'bad[SCHEMA]'], []])
    assert.throws(() => store.addProxies(user.id, { schemas }));
  assert.equal(store.listDatabases()[0].users[0].proxies.length, 1);
  assert.throws(() => store.addProxy(proxy.id, { schema: 'NESTED' }));
  for (const id of [sibling.id, user.id, 'missing'])
    assert.throws(() => store.saveProxy(user.id, { schema: 'REPORTS' }, id), {
      status: 404,
    });
  assert.throws(() =>
    store.saveProxy(user.id, { schema: 'bad[SCHEMA]' }, proxy.id),
  );
  assert.equal(store.get(sibling.id).proxySchema, 'HR');
  store.remove(user.id);
  assert.equal(store.get(proxy.id), null);
  assert.ok(store.get(sibling.id));
});

test('user edits save proxy changes and credentials atomically', (context) => {
  const { store } = fixture(context);
  const db = store.saveDatabase(database).database;
  const input = {
    username: 'GATEWAY',
    proxyChanges: { add: ['HR', 'SALES'], remove: [] },
  };
  const user = store.saveUser(db.id, input, undefined, {
    savePassword: true,
    password: 'original',
  });
  const [hr, sales] = store.listDatabases()[0].users[0].proxies;
  const second = store.saveUser(db.id, { username: 'OTHER' });
  const other = store.addProxy(second.id, { schema: 'HR' });
  const project = store.saveProject({
    name: 'Test',
    connectionIds: [hr.id, sales.id],
  });
  const remove = [{ id: hr.id, schema: 'HR' }];
  const edit = (proxyChanges) =>
    store.saveUser(db.id, { ...input, name: 'New', proxyChanges }, user.id, {
      savePassword: true,
      password: 'updated',
    });
  for (const changes of [
    { add: ['TEST', 'TEST'], remove },
    { add: ['bad[NAME]'], remove },
    { add: [], remove: [{ id: hr.id, schema: 'WRONG' }] },
    { add: ['TEST'], remove: [...remove, { id: other.id, schema: 'HR' }] },
  ]) {
    assert.throws(() => edit(changes));
    assert.equal(store.get(user.id).name, user.name);
    assert.equal(store.getPassword(hr.id), 'original');
    assert.equal(store.listDatabases()[0].users[0].proxies.length, 2);
    assert.deepEqual(store.listProjects()[0], project);
  }
  edit({ add: ['TEST'], remove });
  const proxies = store.listDatabases()[0].users[0].proxies;
  assert.equal(proxies[0].id, sales.id);
  assert.equal(proxies[1].proxySchema, 'TEST');
  assert.equal(store.getPassword(proxies[1].id), 'updated');
  assert.equal(store.get(hr.id), null);
  assert.ok(store.get(other.id));
  assert.deepEqual(store.listProjects()[0].connectionIds, [sales.id]);
});

test('proxy login updates parent credentials', async (context) => {
  const { store } = fixture(context);
  const opened = [],
    closed = [];
  const sessions = {
    async open(profile, password) {
      opened.push({ profile, password });
      return `session-${opened.length}`;
    },
    closeProfile(id) {
      closed.push(id);
    },
    async close() {},
  };
  const server = createApp(store, sessions, { serveStatic: false }).listen(
    0,
    '127.0.0.1',
  );
  await new Promise((resolve) => server.once('listening', resolve));
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, method, body) {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }
  const db = (await request('/databases', 'POST', database)).data.database;
  const user = (
    await request(`/databases/${db.id}/users`, 'POST', {
      username: 'GATEWAY',
      savePassword: true,
      password: 'stored-secret',
    })
  ).data.profile;
  const proxies = (
    await request(`/connections/${user.id}/proxies`, 'POST', {
      schemas: ['HR', 'SALES'],
    })
  ).data.profiles;
  const login = await request(
    `/connections/${proxies[0].id}/connect`,
    'POST',
    {},
  );
  assert.equal(login.status, 200);
  assert.equal(opened[0].password, 'stored-secret');
  assert.equal(opened[0].profile.proxySchema, 'HR');
  assert.ok(!JSON.stringify(login.data).includes('stored-secret'));
  await request(`/connections/${proxies[1].id}/connect`, 'POST', {
    savePassword: true,
    password: 'new-secret',
  });
  assert.equal(store.getPassword(user.id), 'new-secret');
  const userPath = `/databases/${db.id}/users/${user.id}`;
  const writable = { username: 'GATEWAY', readOnly: false };
  await request(userPath, 'PUT', { ...writable, autoCommit: true });
  closed.length = 0;
  const change = await request(userPath, 'PUT', {
    ...writable,
    autoCommit: false,
  });
  assert.deepEqual(
    new Set(change.data.affectedIds),
    new Set([user.id, ...proxies.map((p) => p.id)]),
  );
  assert.deepEqual(change.data.affectedIds, closed);
  assert.equal(store.get(proxies[0].id).autoCommit, false);
  assert.equal(store.getPassword(user.id), 'new-secret');
  await request(userPath, 'PUT', { username: 'GATEWAY' });
  closed.length = 0;
  const add = await request(userPath, 'PUT', {
    username: 'GATEWAY',
    proxyChanges: { add: ['TEST'], remove: [] },
  });
  assert.deepEqual(add.data.affectedIds, []);
  const added = store.list().find((item) => item.proxySchema === 'TEST');
  const remove = await request(userPath, 'PUT', {
    username: 'GATEWAY',
    proxyChanges: { add: [], remove: [{ id: added.id, schema: 'TEST' }] },
  });
  assert.deepEqual(remove.data.affectedIds, [added.id]);
  assert.deepEqual(closed, [added.id]);
  closed.length = 0;
  const path = `/connections/${user.id}/proxies/${proxies[0].id}`;
  const unchanged = await request(path, 'PUT', { schema: ' HR ' });
  assert.deepEqual(unchanged.data.affectedIds, []);
  const duplicate = await request(path, 'PUT', { schema: 'SALES' });
  assert.equal(duplicate.status, 400);
  assert.equal(store.get(proxies[0].id).proxySchema, 'HR');
  assert.deepEqual(closed, []);
  const updated = await request(path, 'PUT', { schema: 'REPORTS' });
  assert.equal(updated.status, 200);
  assert.deepEqual(closed, [proxies[0].id]);
  assert.deepEqual(updated.data.affectedIds, closed);
  assert.equal(updated.data.profile.id, proxies[0].id);
  assert.equal(updated.data.profile.proxySchema, 'REPORTS');
  assert.equal(store.getPassword(proxies[0].id), 'new-secret');
  assert.equal(store.get(proxies[1].id).proxySchema, 'SALES');
  assert.notEqual(
    connectionTarget(store.get(proxies[0].id)),
    connectionTarget(proxies[0]),
  );
  closed.length = 0;
  await request(`/databases/${db.id}/users/${user.id}`, 'PUT', {
    username: 'GATEWAY',
    name: 'Gateway',
    savePassword: true,
  });
  assert.deepEqual(
    new Set(closed),
    new Set([user.id, ...proxies.map((item) => item.id)]),
  );
  const removed = await request(`/databases/${db.id}`, 'DELETE', {});
  assert.equal(removed.data.affectedIds.length, 3);
  assert.equal(store.list().length, 0);
});
