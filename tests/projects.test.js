import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.js';

function fixture(context) {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-projects-'));
  const store = createStore(directory);
  context.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, directory };
}

test('projects keep only profile IDs and survive reopening', (context) => {
  const { store, directory } = fixture(context);
  const { database } = store.saveDatabase({
    name: 'Production',
    type: 'oracle',
    host: 'db.test',
    database: 'PROD',
  });
  const user = store.saveUser(database.id, { username: 'APP' });
  const proxy = store.addProxy(user.id, { schema: 'SALES' });
  const project = store.saveProject({
    name: '  Release  ',
    jiraUrl: 'https://jira.example.test/browse/ABC-123',
    patch: 'v1',
    connectionIds: [user.id, proxy.id, user.id],
    password: 'ignored',
  });
  assert.equal(project.name, 'Release');
  assert.deepEqual(project.connectionIds, [user.id, proxy.id]);
  assert.equal('password' in project, false);
  const reopened = createStore(directory);
  try {
    assert.deepEqual(reopened.listProjects(), [project]);
  } finally {
    reopened.close();
  }
  assert.throws(() =>
    store.saveProject(
      { name: 'broken', connectionIds: [user.id, 'missing'] },
      project.id,
    ),
  );
  assert.deepEqual(store.listProjects(), [project]);
  const other = store.saveProject({ name: 'other', connectionIds: [user.id] });
  store.removeProject(other.id);
  assert.ok(store.get(user.id));
  store.remove(user.id);
  assert.deepEqual(store.listProjects(), [{ ...project, connectionIds: [] }]);
});

test('a project needs only a name and a valid optional URL', (context) => {
  const { store } = fixture(context);
  for (const name of ['', ' ', 'x'.repeat(121), 5])
    assert.throws(() => store.saveProject({ name }));
  for (const jiraUrl of [
    'javascript:alert(1)',
    'file:///local',
    'not a URL',
    'https://name:password@jira.example.test/',
  ])
    assert.throws(() => store.saveProject({ name: 'A', jiraUrl }));
  assert.throws(() => store.saveProject({ name: 'A' }, 'missing'));
  assert.deepEqual(store.listProjects(), []);
  const project = store.saveProject({ name: 'A' });
  assert.deepEqual(project.connectionIds, []);
  assert.equal(project.jiraUrl, '');
  assert.equal(project.patch, '');
});
