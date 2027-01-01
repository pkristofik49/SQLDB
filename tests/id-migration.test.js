import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createCredentialVault } from '../server/credentials.js';
import { createStore } from '../server/store.js';
import { migrateWorkspaceIds } from '../client/migrate-workspace.js';
import { connectionTarget } from '../client/workspace.js';

const user = randomUUID();
const proxy = randomUUID();
const project = randomUUID();
const databaseId = randomUUID();
const groupId = randomUUID();

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'sqldb-migration-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(join(dir, 'sqldb.sqlite'));
  const vault = createCredentialVault(dir);
  db.exec(`
    CREATE TABLE database_groups (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE databases (id TEXT PRIMARY KEY, profile TEXT);
    CREATE TABLE connections (id TEXT PRIMARY KEY, profile TEXT);
    CREATE TABLE credentials (connection_id TEXT PRIMARY KEY
      REFERENCES connections(id) ON DELETE CASCADE, encrypted TEXT);
    CREATE TABLE projects (id TEXT PRIMARY KEY, name, jiraUrl, patch);
    CREATE TABLE project_connections (projectId TEXT REFERENCES projects(id),
      connectionId TEXT REFERENCES connections(id),
      PRIMARY KEY (projectId,connectionId));
    CREATE TABLE app_settings (name TEXT PRIMARY KEY, value TEXT);
    INSERT INTO app_settings VALUES ('autoConnectOnRun','true');
    CREATE TABLE history (id TEXT PRIMARY KEY, connection_id TEXT,
      connection_name,sql,status,duration,row_count,error,created_at);
    INSERT INTO history VALUES ('old','deleted','gone','select 1',
      'ok',10,1,NULL,'2026-01-01');
  `);
  db.prepare('INSERT INTO database_groups VALUES (?,?)').run(groupId, 'Dev');
  db.prepare('INSERT INTO databases VALUES (?,?)').run(
    databaseId,
    JSON.stringify({
      id: databaseId,
      groupId,
      name: 'Test',
      type: 'oracle',
      host: 'localhost',
      port: 1521,
      database: 'test',
    }),
  );
  const insert = db.prepare('INSERT INTO connections VALUES (?,?)');
  insert.run(
    proxy,
    JSON.stringify({
      id: proxy,
      databaseId,
      parentUserId: user,
      proxySchema: 'APP',
    }),
  );
  insert.run(user, JSON.stringify({ id: user, databaseId, username: 'DBA' }));
  db.prepare('INSERT INTO credentials VALUES (?,?)').run(
    user,
    vault.encrypt(user, 'test password', true),
  );
  db.prepare("INSERT INTO projects VALUES (?,'Demo','','')").run(project);
  db.prepare('INSERT INTO project_connections VALUES (?,?)').run(
    project,
    proxy,
  );
  db.close();
  return dir;
}

test('integer migration preserves relations and never reuses IDs', (t) => {
  const dir = fixture(t);
  const store = createStore(dir);
  try {
    assert.equal(store.getPassword('1'), 'test password');
    assert.equal(store.get('1').parentUserId, '2');
    assert.equal(store.listDatabases()[0].groupId, '1');
    assert.deepEqual(store.listProjects()[0].connectionIds, ['1']);
    assert.equal(store.getSettings().autoConnectOnRun, true);
    assert.equal(store.history()[0].connectionId, null);
    assert.equal(store.history()[0].sql, 'select 1');
    const db = new DatabaseSync(join(dir, 'sqldb.sqlite'), { readOnly: true });
    try {
      const row = db.prepare('SELECT * FROM connections WHERE id=1').get();
      assert.equal(row.id, 1);
      assert.equal(JSON.parse(row.profile).parentUserId, 2);
      assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined);
      const sequences = db.prepare('SELECT name FROM sqlite_sequence').all();
      assert.deepEqual(sequences.map((row) => row.name).sort(), [
        'connections',
        'database_categories',
        'database_groups',
        'database_locations',
        'databases',
        'display_themes',
        'history',
        'projects',
        'syntax_palettes',
      ]);
    } finally {
      db.close();
    }
    store.remove('2');
    assert.equal(store.list().length, 0);
    assert.deepEqual(store.listProjects()[0].connectionIds, []);
    const next = store.saveUser('1', { username: 'NEW' });
    assert.equal(next.id, '3');
  } finally {
    store.close();
  }
  createStore(dir).close();
  const backups = readdirSync(dir).filter((n) =>
    n.startsWith('sqldb-before-ids-'),
  );
  assert.equal(backups.length, 1);
  const backup = new DatabaseSync(join(dir, backups[0]), { readOnly: true });
  try {
    assert.equal(backup.prepare('SELECT id FROM projects').get().id, project);
  } finally {
    backup.close();
  }
});

test('missing key rolls back the schema and keeps credentials usable', (t) => {
  const dir = fixture(t);
  const key = join(dir, 'credentials.key');
  const moved = join(dir, 'saved.key');
  renameSync(key, moved);
  assert.throws(() => createStore(dir), /credentials.key/);
  const db = new DatabaseSync(join(dir, 'sqldb.sqlite'), { readOnly: true });
  try {
    const row = db.prepare('SELECT connection_id FROM credentials').get();
    assert.equal(row.connection_id, user);
    assert.equal(db.prepare('SELECT id FROM projects').get().id, project);
  } finally {
    db.close();
  }
  renameSync(moved, key);
  const store = createStore(dir);
  try {
    assert.equal(store.getPassword('1'), 'test password');
  } finally {
    store.close();
  }
});

test('preserves proxy drafts, tab order and DDL settings', async (t) => {
  const store = createStore(fixture(t));
  const rows = store.legacyIds();
  const profile = store.get('1');
  store.close();
  const sql = "select '" + user + "' from dual";
  const draft = {
    id: 5,
    projectId: project,
    connectionId: proxy,
    sql,
    target: connectionTarget({ ...profile, parentUserId: user }),
  };
  const items = new Map([
    ['sqldb-tabs', JSON.stringify([draft])],
    [
      'sqldb-tab-order',
      JSON.stringify([
        ['projects', [project, '']],
        ['connections:' + project, [user, proxy]],
      ]),
    ],
    ['sqldb-definition-options:oracle:' + proxy + ':TABLE', '{}'],
  ]);
  const storage = {
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i],
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  };
  for (let i = 0; i < 2; i++)
    await migrateWorkspaceIds(storage, async () => rows);
  assert.deepEqual(JSON.parse(items.get('sqldb-tabs')), [
    {
      id: 5,
      projectId: '1',
      connectionId: '1',
      sql,
      target: connectionTarget(profile),
    },
  ]);
  assert.deepEqual(JSON.parse(items.get('sqldb-tab-order')), [
    ['projects', ['1', '']],
    ['connections:1', ['2', '1']],
  ]);
  assert.equal(items.get('sqldb-definition-options:oracle:1:TABLE'), '{}');
});
