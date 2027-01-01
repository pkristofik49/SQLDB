import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  existsSync,
  writeFileSync,
} from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.js';
import {
  cloneRepository,
  gitFailure,
  testRepository,
} from '../server/project-git.js';
import { projectAccountLabel } from '../client/connection-tree.js';
import {
  createDirectory,
  listDirectories,
} from '../server/project-directory.js';

function fixture(context) {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-projects-'));
  const store = createStore(directory);
  context.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, directory };
}

test('project labels follow the database and login, not the saved name', () => {
  const account = {
    type: 'postgres',
    name: 'Old name · Reporting',
    databaseName: 'Local',
    userLabel: 'Reporting',
    username: 'reader',
  };
  assert.equal(projectAccountLabel(account), 'Local · reader');
  const local = { type: 'sqlite', name: 'Shop', databaseName: 'Shop' };
  assert.equal(projectAccountLabel(local), 'Shop');
  assert.equal(
    projectAccountLabel({ ...local, userLabel: 'Editor' }),
    'Shop · Editor',
  );
});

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

test('project Git settings persist and validate remotes', async (t) => {
  const { store, directory } = fixture(t);
  const target = join(directory, 'checkout');
  mkdirSync(target);
  for (const gitUrl of [
    '--upload-pack=x',
    'file:///tmp/project',
    'ext::command',
    'https://user:pass@git.test/app',
    'https://git.test/app?token=value',
    'ssh://-bad/path',
    'git@example.org:repo\narg',
  ])
    assert.throws(() => store.saveProject({ name: 'A', gitUrl }));
  const data = { name: 'A', directory, gitDirectory: target };
  let project = store.saveProject({
    ...data,
    gitUrl: 'git@git.test:team/sql.git',
  });
  const reopened = createStore(directory);
  try {
    assert.deepEqual(reopened.listProjects(), [project]);
  } finally {
    reopened.close();
  }
  assert.equal(store.projectDirectory(project.id), directory);
  assert.equal(store.projectDirectory(project.id, true), target);
  const updated = store.saveProject(
    {
      ...data,
      gitUrl: 'ssh://git@git.test:2222/team/sql.git',
    },
    project.id,
  );
  await assert.rejects(cloneRepository(updated, project), { status: 409 });
  const oldClient = store.saveProject({ name: 'Updated' }, project.id);
  assert.equal(oldClient.gitUrl, updated.gitUrl);
  assert.equal(oldClient.gitDirectory, target);
  store.removeProject(project.id);
  assert.ok(existsSync(target));
});

test('SSH projects store paths and reject stale keys', async (t) => {
  const { directory, store } = fixture(t);
  const gitUrl = 'ssh://git@git.test:7999/team/project.git';
  const key = join(directory, "test '& $key");
  writeFileSync(key, 'fixture only');
  writeFileSync(key + '.pub', 'public');
  const data = { name: 'SSH', gitUrl, gitKey: key };
  const saved = store.saveProject(data);
  assert.equal(store.listProjects()[0].gitKey, key);
  const listing = await listDirectories(directory, true);
  assert.ok(listing.files.some((f) => f.path === key));
  assert.ok(!listing.files.some((f) => f.path.endsWith('.pub')));
  assert.ok(!JSON.stringify(listing).includes('fixture only'));
  assert.equal((await listDirectories(directory)).files, undefined);
  await assert.rejects(cloneRepository(saved, { ...saved, gitKey: '' }), {
    status: 409,
  });
  for (const gitKey of [directory, key + '.pub', 'relative', key + 'x']) {
    assert.throws(() => store.saveProject({ ...data, gitKey }));
    await assert.rejects(testRepository({ ...data, gitKey }), { status: 400 });
  }
  const changed = store.saveProject(
    {
      name: 'Web',
      gitUrl: 'https://git.test/team/project.git',
    },
    saved.id,
  );
  assert.equal(changed.gitKey, '');
});

test('Plink errors use PuTTY instructions', () => {
  for (const [stderr, code] of [
    ['The host key is not cached for this server', 'gitPuttyHost'],
    ['Cannot answer interactive prompts in batch mode', 'gitPuttyDenied'],
    ['Unable to use key file "private.ppk"', 'gitPuttyFormat'],
    ['plink: command not found', 'gitPlinkMissing'],
    ['does not match the key PuTTY has cached', 'gitHostChanged'],
  ])
    assert.equal(gitFailure({ stderr }, true, true), 'projects.' + code);
});

test('SSH signature mismatch takes precedence over permission denied', () => {
  const stderr = [
    'debug1: send_pubkey_test: no mutual signature algorithm',
    'git@example.test: Permission denied (publickey).',
  ].join('\n');
  for (const testing of [true, false])
    assert.equal(
      gitFailure({ stderr }, testing),
      'projects.gitSignatureMismatch',
    );
});

test('Git diagnostics distinguish causes without exposing stderr', () => {
  const debug = 'debug1: Authentications that can continue: publickey\n';
  assert.equal(
    gitFailure({ stderr: debug + 'repository not found' }, true),
    'projects.gitDenied',
  );
  for (const [stderr, code] of [
    ['Permission denied (publickey).', 'gitKeyDenied'],
    ['Host key verification failed.', 'gitHostUnknown'],
    ['REMOTE HOST IDENTIFICATION HAS CHANGED!', 'gitHostChanged'],
    ['Load key "private": invalid format', 'invalidGitKey'],
    ['Could not resolve hostname', 'gitDns'],
    ['Connection refused', 'gitNetwork'],
    ['repository not found', 'gitDenied'],
    ['unexpected secret', 'gitFailed'],
  ])
    assert.equal(gitFailure({ stderr }, false), 'projects.' + code);
});

test('existing projects migrate without losing their metadata', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-migration-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const raw = new DatabaseSync(join(directory, 'sqldb.sqlite'));
  raw.exec(`
    CREATE TABLE projects (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      jiraUrl TEXT NOT NULL, patch TEXT NOT NULL
    );
    INSERT INTO projects VALUES ('old','Test','https://jira.test/1','patch');
  `);
  raw.close();
  const store = createStore(directory);
  try {
    const [old] = store.listProjects();
    assert.equal(old.directory, '');
    assert.equal(old.gitDirectory, '');
    assert.equal(old.gitUrl, '');
    assert.equal(old.gitKey, '');
    assert.equal(old.patch, 'patch');
    assert.equal(old.jiraUrl, 'https://jira.test/1');
    assert.equal(old.id, '1');
    assert.equal(store.saveProject({ ...old, directory }, old.id).id, old.id);
    assert.equal(store.projectDirectory(old.id), directory);
  } finally {
    store.close();
  }
});

test('create a single new folder without overwriting entries', async (ctx) => {
  const { directory } = fixture(ctx);
  const name = 'Příprava SQL & patch';
  const child = join(directory, name);
  assert.deepEqual(await createDirectory(directory, name), {
    directory: child,
  });
  assert.deepEqual((await listDirectories(child)).folders, []);
  for (const existing of [name, 'sqldb.sqlite']) {
    await assert.rejects(createDirectory(directory, existing), { status: 409 });
  }
  for (const invalid of ['', ' ', null, '.', '..', 'a/b', 'a\\b', '../bad']) {
    await assert.rejects(createDirectory(directory, invalid), { status: 400 });
  }
  await assert.rejects(createDirectory('relative', name));
  assert.deepEqual((await listDirectories(directory)).folders, [
    { name, path: child },
  ]);
});

test('folder picker returns immediate directories only', async (context) => {
  const { directory } = fixture(context);
  const child = join(directory, 'Složka & SQL');
  mkdirSync(join(child, 'nested'), { recursive: true });
  const result = await listDirectories(directory);
  assert.deepEqual(result.folders, [{ name: 'Složka & SQL', path: child }]);
  assert.equal((await listDirectories(child)).parent, directory);
  await assert.rejects(listDirectories('relative/path'));
  await assert.rejects(listDirectories(join(directory, 'sqldb.sqlite')));
  await assert.rejects(listDirectories(join(directory, 'missing')));
});

test('directory links validate, persist and detach safely', (context) => {
  const { store, directory } = fixture(context);
  const folder = join(directory, 'Příprava SQL & test');
  mkdirSync(folder);
  const project = store.saveProject({ name: 'Release', directory: folder });
  const other = createStore(directory);
  try {
    assert.equal(other.projectDirectory(project.id), folder);
    assert.equal(other.listProjects()[0].directory, folder);
  } finally {
    other.close();
  }
  for (const invalid of [
    '.',
    join(folder, 'missing'),
    join(directory, 'sqldb.sqlite'),
  ])
    assert.throws(() =>
      store.saveProject({ ...project, directory: invalid }, project.id),
    );
  assert.equal(store.projectDirectory(project.id), folder);
  store.saveProject({ ...project, directory: '' }, project.id);
  assert.throws(() => store.projectDirectory(project.id));
  assert.ok(existsSync(folder));
  store.saveProject(project, project.id);
  store.removeProject(project.id);
  assert.ok(existsSync(folder));
  assert.throws(() => store.projectDirectory(project.id));
});
