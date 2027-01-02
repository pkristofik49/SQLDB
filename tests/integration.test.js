import { defaultTypes, queryDefaults } from '../shared/explorer-options.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { createStore, validateProfile } from '../server/store.js';
import { seedDemo } from '../server/demo.js';
import { createSessions } from '../server/sessions.js';
import { testConnection } from '../server/connection-test.js';
import { createApp } from '../server/app.js';
import { toCsv, tableQuery } from '../client/utils.js';
import { defaultGrid } from '../shared/grid.js';

let directory, store, sessions, server, base, sessionId;
async function request(path, method = 'GET', body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
before(async () => {
  directory = mkdtempSync(join(tmpdir(), 'sqldb-test-'));
  store = createStore(directory);
  seedDemo(directory, store);
  sessions = createSessions({ getSettings: store.getSettings });
  server = createApp(store, sessions, { serveStatic: false }).listen(
    0,
    '127.0.0.1',
  );
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  await sessions.shutdown();
  await new Promise((resolve) => server.close(resolve));
  store.close();
  // Only the exact temporary directory created by this suite is removed.
  rmSync(directory, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  });
});

test('manual file locations persist and protect built-in roots', async () => {
  const path = mkdtempSync(join(directory, 'files-'));
  const file = join(path, 'sample.sql');
  writeFileSync(file, 'select 1');
  const url = '/locations';
  const add = (name, folder = path) =>
    request(url, 'POST', { name, path: folder, id: 'sqldb' });
  assert.equal((await add('   ')).status, 400);
  assert.equal((await add(' SqLdB ')).status, 409);
  assert.equal((await add('Local', file)).status, 400);
  const { data, status } = await add(' Účty ');
  assert.equal(status, 201);
  assert.notEqual(data.id, 'sqldb');
  assert.equal(data.name, 'Účty');
  assert.equal((await add('ÚČTY'.normalize('NFD'))).status, 409);
  const reopened = createStore(directory);
  try {
    assert.deepEqual(
      reopened.fileLocations.list().map((r) => ({ ...r })),
      [data],
    );
  } finally {
    reopened.close();
  }
  const route = url + '/' + data.id;
  const files = () => request(route + '/files', 'POST', {});
  assert.equal((await files()).data.entries[0].name, 'sample.sql');
  assert.equal((await request(url + '/sqldb', 'DELETE')).status, 404);
  assert.equal((await request(route, 'DELETE')).status, 200);
  assert.equal((await files()).status, 404);
  assert.deepEqual((await request(url)).data, []);
  assert.equal(readFileSync(file, 'utf8'), 'select 1');
});

test('connection tests use existing SQLite files without saving', async () => {
  const path = '/connections/test';
  const before = store.list();
  const { filename } = store.get('demo-sqlite');
  const check = (filename) =>
    request(path, 'POST', { type: 'sqlite', filename, createFile: true });
  assert.deepEqual(await check(filename), { status: 200, data: { ok: true } });
  const missing = join(directory, 'missing.sqlite');
  assert.equal((await check(missing)).status, 400);
  assert.equal(existsSync(missing), false);
  const invalid = join(directory, 'invalid.sqlite');
  writeFileSync(invalid, 'not a database');
  assert.equal((await check(invalid)).status, 400);
  assert.deepEqual(store.list(), before);
});

test('test credentials stay bound to the saved endpoint', async () => {
  const input = {
    type: 'oracle',
    host: 'db.test',
    port: 1521,
    database: 'orcl',
    username: 'reader',
    savedUserId: '4',
  };
  const user = validateProfile({ ...input, name: 'reader' }, '4');
  const vault = {
    get: () => ({ ...user, hasSavedPassword: true }),
    getPassword: () => 'saved',
  };
  const calls = [];
  const temporary = {
    open(profile, password) {
      calls.push(password);
      return 'temp';
    },
    close(id) {
      calls.push(id);
    },
  };
  for (const changes of [
    { host: 'other' },
    { username: 'other' },
    { oracleMode: 'thick' },
    { oracleClientLibDir: 'other' },
  ])
    await assert.rejects(
      testConnection({ ...input, ...changes }, vault, temporary),
    );
  assert.deepEqual(calls, []);
  await testConnection(input, vault, temporary);
  await testConnection(
    { ...input, savedUserId: undefined, password: 'draft' },
    vault,
    temporary,
  );
  assert.deepEqual(calls, ['saved', 'temp', 'draft', 'temp']);
});

test('worksheet files are isolated and detect stale saves', async () => {
  const url = '/worksheet-files/query-1760000000000-abcdef0123456789.sql';
  const put = (sql, revision = null) => request(url, 'PUT', { sql, revision });
  const sql = '-- Příliš\nSELECT 1;';
  assert.equal((await request(url)).status, 404);
  const { revision } = (await put(sql)).data;
  assert.ok(revision);
  assert.deepEqual((await request(url)).data, {
    sql,
    revision,
    filePath: join(directory, 'worksheets', url.split('/').at(-1)),
  });
  assert.equal((await put('changed', revision)).status, 200);
  assert.equal((await put('stale', revision)).status, 409);
  assert.equal((await request(url)).data.sql, 'changed');
  assert.equal((await put(null)).status, 400);
  const updated = (await request(url)).data.revision;
  assert.equal((await put('x'.repeat(300000), updated)).status, 200);
  assert.equal((await put('x'.repeat(4000001))).status, 400);
  for (const bad of ['sqldb.sqlite', '..%2fother.sql', 'test.sql'])
    assert.equal(
      (
        await request('/worksheet-files/' + bad, 'PUT', {
          sql,
          revision: null,
        })
      ).status,
      400,
    );
});

test('same-second worksheets never share a file', async () => {
  const prefix = 'DB_účet[HR]_sqleditor_20261231_070809_';
  const path = (name) => '/worksheet-files/' + encodeURIComponent(name);
  const save = (file, sql, revision = null) =>
    request(path(file), 'PUT', { sql, revision });
  const name = prefix + '1.sql';
  const first = await save(name, 'same');
  const other = await save(name, 'same');
  assert.equal(first.data.file, name);
  assert.equal(other.data.file, prefix + '2.sql');
  const second = other.data.file;
  assert.equal((await save(second, 'edited', other.data.revision)).status, 200);
  assert.equal((await request(path(second))).data.sql, 'edited');
  assert.equal((await request(path(name))).data.sql, 'same');
  const moved = await request(path(name) + '/rename', 'POST', {
    revision: first.data.revision,
    title: 'Legacy worksheet',
  });
  assert.equal(moved.status, 200);
  assert.equal(
    (await request(path(name))).data.fileName,
    'Legacy worksheet.sql',
  );
  assert.equal((await request(path(name))).data.sql, 'same');
  for (const bad of ['../' + name, 'C:' + name, 'sub\\' + name, ' ' + name])
    assert.equal((await save(bad, 'bad')).status, 400);
});

test('file menu acts only on the confirmed file inside a project', async () => {
  const root = mkdtempSync(join(directory, 'file-menu-'));
  const project = store.saveProject({ name: 'File menu', directory: root });
  const api = '/projects/' + project.id + '/files';
  const inspect = (path) => request(api, 'POST', { action: 'inspect', path });
  const file = join(root, 'test.txt');
  writeFileSync(file, 'original');
  try {
    assert.equal((await inspect('')).status, 400);
    assert.equal((await inspect('../test.txt')).status, 400);
    const path = 'test.txt';
    const { stamp } = (await inspect(path)).data;
    const change = (title) =>
      request(api, 'POST', { action: 'rename', title, path, stamp });
    assert.equal((await change('../outside')).status, 400);
    writeFileSync(file, 'changed elsewhere');
    const remove = (stamp) =>
      request(api, 'POST', { action: 'delete', path, stamp });
    assert.equal((await remove(stamp)).status, 412);
    assert.equal((await change('other')).status, 412);
    assert.equal(readFileSync(file, 'utf8'), 'changed elsewhere');
    assert.equal((await remove((await inspect(path)).data.stamp)).status, 200);
    assert.equal(existsSync(file), false);
  } finally {
    await request('/projects/' + project.id, 'DELETE', {});
  }
});

test('explorer edits SQL scripts and protects other text', async () => {
  const root = mkdtempSync(join(directory, 'scripts-'));
  const open = (path) =>
    request('/locations/sqldb/files', 'POST', { editor: true, path });
  const url = (doc) => '/worksheet-files/' + doc.file;
  const save = (doc) =>
    request(url(doc), 'PUT', { sql: 'updated', revision: doc.revision });
  const rename = (doc) =>
    request(url(doc) + '/rename', 'POST', {
      title: 'renamed',
      revision: doc.revision,
    });
  store.saveSetting('worksheetDirectory', root);
  try {
    writeFileSync(join(root, 'report.pkb'), 'BEGIN null; END;');
    writeFileSync(join(root, 'notes.txt'), 'original');
    writeFileSync(join(root, 'binary.sql'), Buffer.from([255, 0]));
    assert.equal((await open('../outside.sql')).status, 400);
    assert.equal((await open('binary.sql')).status, 400);
    const notes = (await open('notes.txt')).data;
    assert.equal(notes.fileReadOnly, true);
    assert.equal((await save(notes)).status, 400);
    assert.equal((await rename(notes)).status, 400);
    assert.equal(readFileSync(join(root, 'notes.txt'), 'utf8'), 'original');
    const doc = (await open('report.pkb')).data;
    assert.equal(doc.sql, 'BEGIN null; END;');
    assert.equal(doc.fileReadOnly, false);
    assert.equal((await open('report.pkb')).data.file, doc.file);
    assert.equal((await rename(doc)).data.fileName, 'renamed.pkb');
    assert.equal((await save(doc)).status, 200);
    assert.equal(readFileSync(join(root, 'renamed.pkb'), 'utf8'), 'updated');
    assert.equal((await open('renamed.pkb')).data.file, doc.file);
  } finally {
    store.saveSetting('worksheetDirectory', '');
  }
});

test('lazy SQL folders and stable file identity after rename', async () => {
  const root = mkdtempSync(join(directory, 'sql-root-'));
  const api = (n) => '/worksheet-files/w-' + String(n).padStart(32, '0');
  const save = (n, data) => request(api(n), 'PUT', data);
  const rename = (n, data) => request(api(n) + '/rename', 'POST', data);
  const draft = {
    connectionId: 'demo-sqlite',
    revision: null,
    title: 'sqleditor_14',
  };
  const db = join(root, 'Demo_·_E-shop');
  const folder = join(db, 'SQLite');
  store.saveSetting('worksheetDirectory', root);
  try {
    const suggest = async () => {
      const result = await request('/worksheet-files/suggest', 'POST', draft);
      return result.data.names[0];
    };
    assert.equal(await suggest(), 'sqleditor_1.sql');
    assert.equal((await rename(1, draft)).status, 200);
    assert.equal((await save(1, { ...draft, sql: ' ' })).status, 400);
    assert.equal(existsSync(db), false);
    const sql = 'select 1';
    const saved = (await save(1, { ...draft, sql })).data;
    assert.equal(saved.filePath, join(folder, 'sqleditor_1.sql'));
    const unbound = await save(2, { ...draft, sql, connectionId: null });
    assert.equal(unbound.data.filePath, join(root, 'sqleditor_1.sql'));
    const other = await save(3, { ...draft, sql });
    assert.equal(other.data.fileName, 'sqleditor_2.sql');
    assert.equal(await suggest(), 'sqleditor_3.sql');
    const reserved = ['sqleditor_3'];
    const fourth = await save(4, { ...draft, sql, reserved });
    assert.equal(fourth.data.fileName, 'sqleditor_4.sql');
    const revision = saved.revision;
    const move = (title) => rename(1, { title, revision });
    assert.equal((await move('../invalid')).status, 400);
    assert.equal((await move('sqleditor_2')).status, 409);
    assert.equal((await move('Report 1')).status, 200);
    assert.equal(await suggest(), 'sqleditor_1.sql');
    assert.equal(existsSync(saved.filePath), false);
    assert.equal(
      (await request(api(1))).data.filePath,
      join(folder, 'Report 1.sql'),
    );
    assert.equal((await request(api(2))).data.filePath, unbound.data.filePath);
    const update = await save(1, { sql: 'select 2', revision });
    assert.equal(update.status, 200);
    assert.equal(
      readFileSync(join(folder, 'Report 1.sql'), 'utf8'),
      'select 2',
    );
    assert.equal(readFileSync(unbound.data.filePath, 'utf8'), sql);
  } finally {
    store.saveSetting('worksheetDirectory', '');
  }
});

test('only new worksheets use the selected folder', async () => {
  const set = (value) =>
    request('/settings/worksheetDirectory', 'PUT', { value });
  const original = join(directory, 'worksheets');
  const custom = mkdtempSync(join(directory, 'SQL úlohy-'));
  const file = (id) => `query-176000000000${id}-abc123abc123abcd.sql`;
  const save = (id, sql, revision = null) =>
    request('/worksheet-files/' + file(id), 'PUT', { sql, revision });
  const first = await save(1, 'old');
  try {
    assert.equal((await set(custom)).data.worksheetDirectory, custom);
    for (const bad of [false, null, '../sql', join(custom, 'missing')])
      assert.equal((await set(bad)).status, 400);
    const updated = await save(1, 'still here', first.data.revision);
    assert.equal(updated.data.filePath, join(original, file(1)));
    const second = await save(2, 'new');
    assert.equal(second.data.filePath, join(custom, file(2)));
    assert.equal(readFileSync(join(custom, file(2)), 'utf8'), 'new');
    const browse = (path = '', read = false) =>
      request('/locations/sqldb/files', 'POST', { path, read });
    assert.deepEqual((await browse()).data.entries, [
      { name: file(2), folder: false },
    ]);
    assert.equal((await browse(file(2), true)).data.text, 'new');
    assert.equal((await browse('../worksheets')).status, 400);
    assert.equal(existsSync(join(original, file(2))), false);
    const reopened = createStore(directory);
    try {
      assert.equal(reopened.getSettings().worksheetDirectory, custom);
      assert.equal(reopened.worksheets.read(file(2)).sql, 'new');
    } finally {
      reopened.close();
    }
    writeFileSync(join(custom, file(3)), 'unrelated');
    assert.equal((await save(3, 'collision')).status, 409);
    assert.equal(readFileSync(join(custom, file(3)), 'utf8'), 'unrelated');
    assert.equal(store.worksheets.read(file(3)), null);
    assert.equal((await set('')).data.worksheetDirectory, '');
    assert.equal((await browse(file(1), true)).data.text, 'still here');
    const after = await save(2, 'updated', second.data.revision);
    assert.equal(after.data.filePath, join(custom, file(2)));
    assert.equal((await save(2, 'stale', second.data.revision)).status, 409);
    assert.equal(readFileSync(join(custom, file(2)), 'utf8'), 'updated');
    assert.equal(
      (await save(4, 'default')).data.filePath,
      join(original, file(4)),
    );
  } finally {
    await set('');
  }
});

test('project files use a named subfolder or the assigned folder', async () => {
  const root = mkdtempSync(join(directory, 'Drafts-'));
  const custom = mkdtempSync(join(directory, 'Project-'));
  const project = store.saveProject({ name: 'Úpravy skladu' });
  const own = store.saveProject({ name: 'Other', directory: custom });
  const file = 'Test_USER_sqleditor_20261231_070809_1.sql';
  const save = (projectId, sql, revision = null, name = file) =>
    request('/worksheet-files/' + name, 'PUT', { sql, revision, projectId });
  try {
    store.saveSetting('worksheetDirectory', root);
    const first = (await save(project.id, 'first')).data;
    assert.equal(first.filePath, join(root, project.name, file));
    const second = (await save(own.id, 'other')).data;
    assert.notEqual(second.file, first.file);
    assert.equal(second.filePath, join(custom, second.file));
    assert.equal(readFileSync(second.filePath, 'utf8'), 'other');
    const plain = (await save('', 'plain')).data;
    assert.equal(plain.filePath, join(root, plain.file));
    store.saveSetting('worksheetDirectory', '');
    store.saveProject({ name: 'New name' }, project.id);
    const update = await save(project.id, 'updated', first.revision);
    assert.equal(update.data.filePath, first.filePath);
    assert.equal(readFileSync(first.filePath, 'utf8'), 'updated');
    const renamed = (await save(project.id, 'renamed')).data;
    assert.equal(
      renamed.filePath,
      join(directory, 'worksheets', 'New name', renamed.file),
    );
    const reopened = createStore(directory);
    try {
      assert.equal(reopened.worksheets.read(file).sql, 'updated');
    } finally {
      reopened.close();
    }
  } finally {
    store.saveSetting('worksheetDirectory', '');
    store.removeProject(project.id);
    store.removeProject(own.id);
  }
});

test('an older draft joins its project only after a valid edit', () => {
  const project = store.saveProject({ name: '../Test: A\\B' });
  const file = 'query-1760000000099-abc123abc123abcd.sql';
  const save = (sql, revision, projectId) =>
    store.worksheets.save(file, { sql, revision, projectId });
  try {
    const old = save('original', null);
    assert.throws(() => save('bad', 'stale', project.id), { status: 409 });
    const draft = save('changed', old.revision, project.id);
    assert.equal(
      draft.filePath,
      join(directory, 'worksheets', '.._Test_ A_B', file),
    );
    assert.equal(readFileSync(old.filePath, 'utf8'), 'original');
    assert.equal(readFileSync(draft.filePath, 'utf8'), 'changed');
    assert.equal(store.worksheets.read(file).filePath, draft.filePath);
  } finally {
    store.removeProject(project.id);
  }
  assert.equal(store.worksheets.read(file).sql, 'changed');
});

test('themes persist and only accept supported attributes', async () => {
  const url = '/themes';
  const list = async () => (await request(url)).data;
  const original = await list();
  assert.deepEqual(
    original.map((i) => i.id),
    ['dark', 'light', 'darkBlue', 'lightBlue', 'darkPlum', 'lightPlum'],
  );
  const values = {
    codeSize: 18,
    codeStyle: 'bold',
    uiStyle: 'italic',
    'sql-background': '#112233',
    lineHeight: 1.6,
  };
  const input = { name: 'Ocean', base: 'light', values };
  for (const bad of [
    { name: ' ' },
    { name: 'Light green theme' },
    { name: 'Dark blue theme' },
    { name: 'Světlý švestkový motiv' },
    { base: 'unknown' },
    { values: { codeSize: -1 } },
    { values: { 'sql-background': 'url(foo)' } },
    { values: { 'sql-keyword': '#111111' } },
    { values: { margin: '#123456' } },
    { values: { codeFont: 'Cursive' } },
    { values: { uiStyle: 700 } },
    { values: { codeStyle: 'unsupported' } },
  ]) {
    const r = await request(url, 'POST', { ...input, ...bad });
    assert.equal(r.status, 400);
  }
  const added = await request(url, 'POST', input);
  assert.equal(added.status, 201);
  const id = added.data.id;
  assert.match(id, /^\d+$/);
  assert.equal((await request(url, 'POST', input)).status, 400);
  assert.equal((await request(url + '/dark', 'DELETE')).status, 400);
  assert.equal((await request(url + '/dark', 'PUT', input)).status, 400);
  const light = { ...original[1], values };
  assert.equal((await request(url + '/light', 'PUT', light)).status, 200);
  const second = createStore(directory);
  try {
    assert.deepEqual(second.themes(), [
      original[0],
      light,
      ...original.slice(2),
      { ...input, id },
    ]);
  } finally {
    second.close();
  }
  await request(url + '/light', 'PUT', original[1]);
  await request(url + '/' + id, 'DELETE');
  assert.deepEqual(await list(), original);
});

test('palettes persist separately and reject backgrounds', async () => {
  const url = '/palettes';
  const list = async () => (await request(url)).data;
  const initial = await list();
  assert.deepEqual(
    initial.map((p) => p.id),
    ['dark', 'light', 'navigator'],
  );
  const data = {
    base: 'navigator',
    name: 'Custom',
    values: {
      'sql-text': '#112233',
      'sql-comment-italic': true,
    },
  };
  for (const key of ['sql-background', 'sql-editor-background', 'codeSize']) {
    const res = await request(url, 'POST', {
      ...data,
      values: { [key]: '#ffffff' },
    });
    assert.equal(res.status, 400);
  }
  const { id } = (await request(url, 'POST', data)).data;
  const updated = { ...initial[2], values: data.values };
  await request(url + '/navigator', 'PUT', updated);
  const second = createStore(directory);
  try {
    assert.deepEqual(second.palettes.themes(), [
      initial[0],
      initial[1],
      updated,
      { ...data, id },
    ]);
  } finally {
    second.close();
  }
  assert.equal((await request(url + '/navigator', 'DELETE')).status, 400);
  await request(url + '/navigator', 'PUT', initial[2]);
  await request(url + '/' + id, 'DELETE');
  assert.deepEqual(await list(), initial);
});

test('SQLite settings persist and validate individual switches', async () => {
  const path = '/settings';
  const initial = {
    disabledEngines: [],
    worksheetDirectory: '',
    databaseLocations: [{ id: '1', name: 'LOCAL' }],
    databaseLabel: '(DATABASE_CATEGORY) DATABASE_NAME (DATABASE_LOCATION)',
    activityBar: {
      order: [
        'connections',
        'explorer',
        'projects',
        'files',
        'locations',
        'network',
        'sql',
      ],
      hidden: [],
    },
    connectionToolbar: [
      'category',
      'location',
      'view',
      'folders',
      'database',
      'folder',
      'pane',
    ],
    databaseCategories: [
      { id: '1', name: 'DEV' },
      { id: '2', name: 'ACC' },
      { id: '3', name: 'PROD' },
    ],
    defaultWorksheetDirectory: join(directory, 'worksheets'),
    grid: null,
    ...queryDefaults,
    explorerTypes: defaultTypes,
    autoLoadObjects: true,
    example: false,
    showLineNumbers: true,
    separatePackages: true,
    autoConnectOnRun: false,
    clonePasswordsOnTargetChange: false,
  };
  assert.deepEqual((await request(path)).data, initial);
  const put = (name, value) => request(path + '/' + name, 'PUT', { value });
  for (const [name, value] of [
    ['systemBatchSize', 0],
    ['disabledEngines', null],
    ['disabledEngines', ['unknown']],
    ['disabledEngines', ['sqlite', 'sqlite']],
    ['systemBatchSize', 100001],
    ['outputRows', -1],
    ['outputLength', 0.5],
    ['outputBatch', 0],
    ['outputBatch', 1001],
    ['userTimeout', -1],
    ['systemTimeout', 1.2],
    ['userTimeout', 2147484],
    ['explorerTypes', { ...defaultTypes, hidden: ['BAD'] }],
    ['explorerTypes', { ...defaultTypes, order: [] }],
    ['activityBar', { ...initial.activityBar, hidden: ['unknown'] }],
  ])
    assert.equal((await put(name, value)).status, 400);
  const databaseLabel = 'DATABASE_NAME [DATABASE_CATEGORY]';
  const activityBar = {
    order: ['separator-1', ...initial.activityBar.order].reverse(),
    hidden: ['projects', 'separator-1'],
  };
  assert.equal((await put('activityBar', activityBar)).status, 200);
  const connectionToolbar = [...initial.connectionToolbar].reverse();
  connectionToolbar.unshift('separator-2');
  connectionToolbar.splice(3, 0, 'separator-1');
  for (const value of [
    null,
    [],
    connectionToolbar.slice(0, -1),
    ['pane', ...connectionToolbar],
    ['separator-1', ...connectionToolbar],
    ['separator-x', ...connectionToolbar],
    initial.connectionToolbar.slice(1),
    [...initial.connectionToolbar.slice(1), 'location'],
    ['unknown', ...connectionToolbar.slice(1)],
  ])
    assert.equal((await put('connectionToolbar', value)).status, 400);
  assert.equal((await put('connectionToolbar', connectionToolbar)).status, 200);
  for (const value of [
    '',
    'DATABASE_LOCATION',
    null,
    'DATABASE_NAME'.repeat(21),
  ])
    assert.equal((await put('databaseLabel', value)).status, 400);
  assert.equal((await put('databaseLabel', databaseLabel)).status, 200);
  const legacyGrid = { ...defaultGrid, paddingY: 0, paddingX: 13 };
  delete legacyGrid.fontStyle;
  assert.equal((await put('grid', legacyGrid)).status, 200);
  const invalid = { ...legacyGrid, fontStyle: 'unknown' };
  assert.equal((await put('grid', invalid)).status, 400);
  const grid = { ...legacyGrid, fontStyle: 'boldItalic' };
  assert.equal((await put('grid', grid)).status, 200);
  for (const paddingX of [true, -1, 1000, 1.5, '1px'])
    assert.equal((await put('grid', { ...grid, paddingX })).status, 400);
  assert.equal((await put('showLineNumbers', false)).status, 200);
  assert.equal((await put('separatePackages', false)).status, 200);
  assert.equal((await put('example', true)).status, 200);
  assert.equal((await put('autoConnectOnRun', true)).status, 200);
  for (const value of ['false', null, 0, {}, undefined])
    assert.equal((await put('showLineNumbers', value)).status, 400);
  assert.equal((await put('unknown', true)).status, 400);
  assert.equal((await put('__proto__', true)).status, 400);
  const saved = {
    ...initial,
    databaseLabel,
    activityBar,
    connectionToolbar,
    grid,
    example: true,
    showLineNumbers: false,
    separatePackages: false,
    autoConnectOnRun: true,
  };
  assert.deepEqual((await request(path)).data, saved);
  const second = createStore(directory);
  try {
    assert.deepEqual(second.getSettings(), saved);
  } finally {
    second.close();
  }
});

test('settings sections commit or roll back together', async () => {
  const before = store.getSettings();
  const themes = store.themes();
  const values = { example: !before.example, databaseLabel: 'DATABASE_NAME' };
  const collections = {
    categories: { remove: [], save: [{ id: 'new-1', name: 'TEST' }] },
    themes: {
      remove: [],
      selected: 'new-blue',
      save: [{ id: 'new-blue', name: 'Custom', base: 'dark', values: {} }],
    },
    locations: { remove: [], save: [{ id: 'new-2', name: 'LOCAL' }] },
  };
  const save = () => request('/settings', 'PUT', { values, collections });
  assert.equal((await save()).status, 409);
  assert.deepEqual(store.getSettings(), before);
  assert.deepEqual(store.themes(), themes);
  collections.locations.save[0].name = 'EU';
  const { data, status } = await save();
  assert.equal(status, 200);
  assert.equal(data.settings.example, values.example);
  assert.equal(data.settings.databaseLabel, 'DATABASE_NAME');
  assert.equal(data.settings.databaseCategories.at(-1).name, 'TEST');
  assert.equal(data.settings.databaseLocations.at(-1).name, 'EU');
  assert.equal(data.appearance.themes.id, store.themes().at(-1).id);
  store.deleteTheme(data.appearance.themes.id);
  store.removeCategory(data.settings.databaseCategories.at(-1).id);
  store.removeLocation(data.settings.databaseLocations.at(-1).id);
  for (const key of Object.keys(values)) store.saveSetting(key, before[key]);
});

test('database category references survive renames and reopens', async () => {
  const url = '/settings/database-categories';
  const add = (name) => request(url, 'POST', { name });
  assert.equal((await add(' dev ')).status, 409);
  assert.equal((await add(' ')).status, 400);
  const created = await add(' QA ');
  assert.equal(created.status, 201);
  const category = created.data.at(-1);
  assert.equal(category.name, 'QA');
  const path = url + '/' + category.id;
  const profile = {
    name: 'Category test',
    type: 'postgres',
    host: 'localhost',
    port: 5432,
    database: 'example',
    categoryId: category.id,
  };
  const post = (data) => request('/databases', 'POST', data);
  assert.equal((await post({ ...profile, categoryId: '999' })).status, 404);
  const { database } = (await post(profile)).data;
  const dbPath = '/databases/' + database.id;
  try {
    store.saveUser(database.id, { name: 'Reader', username: 'reader' });
    assert.equal((await request(path, 'DELETE')).status, 409);
    assert.equal((await request(path, 'PUT', { name: 'TEST' })).status, 200);
    const second = createStore(directory);
    try {
      const saved = second.listDatabases().find((d) => d.id === database.id);
      assert.equal(saved.categoryId, category.id);
      assert.equal(second.getSettings().databaseCategories.at(-1).name, 'TEST');
    } finally {
      second.close();
    }
    const changed = await request(dbPath, 'PUT', {
      ...profile,
      categoryId: null,
    });
    assert.deepEqual(changed.data.affectedIds, []);
    assert.equal(changed.data.database.categoryId, null);
    assert.equal((await request(path, 'DELETE')).status, 200);
  } finally {
    await request(dbPath, 'DELETE');
  }
});

test('database locations persist and protect assigned names', async () => {
  const url = '/settings/database-locations';
  const add = (name) => request(url, 'POST', { name });
  assert.equal((await add(' local ')).status, 409);
  assert.equal((await add(' ')).status, 400);
  const created = await add(' Praha ');
  assert.equal(created.status, 201);
  const location = created.data.at(-1);
  assert.equal(location.name, 'Praha');
  const path = url + '/' + location.id;
  const data = {
    type: 'postgres',
    name: 'Location test',
    host: 'localhost',
    database: 'test',
    port: 5432,
    categoryId: '1',
  };
  const post = (locationId) =>
    request('/databases', 'POST', { ...data, locationId });
  assert.equal((await post('999')).status, 404);
  const { database } = (await post(location.id)).data;
  const dbPath = '/databases/' + database.id;
  try {
    store.saveUser(database.id, { name: 'Reader', username: 'reader' });
    assert.equal((await request(path, 'DELETE')).status, 409);
    await request(path, 'PUT', { name: 'Brno' });
    const updated = await request(dbPath, 'PUT', data);
    assert.equal(updated.data.database.locationId, location.id);
    const reopened = createStore(directory);
    try {
      const saved = reopened.listDatabases().find((d) => d.id === database.id);
      assert.equal(saved.locationId, location.id);
      assert.equal(saved.categoryId, '1');
      assert.equal(
        reopened.getSettings().databaseLocations.at(-1).name,
        'Brno',
      );
    } finally {
      reopened.close();
    }
    const cleared = await request(dbPath, 'PUT', { ...data, locationId: null });
    assert.deepEqual(cleared.data.affectedIds, []);
    assert.equal(cleared.data.database.locationId, null);
    assert.equal((await request(path, 'DELETE')).status, 200);
  } finally {
    await request(dbPath, 'DELETE');
  }
});

test('profiles persist, exclude passwords and validate ports', async () => {
  const result = await request('/connections', 'POST', {
    name: 'Postgres test',
    type: 'postgres',
    host: 'localhost',
    port: 5432,
    database: 'test',
    username: 'reader',
    password: 'never-persist',
  });
  assert.equal(result.status, 201);
  assert.equal(result.data.readOnly, true);
  assert.equal(result.data.password, undefined);
  assert.equal(store.get(result.data.id).password, undefined);
  assert.throws(
    () =>
      validateProfile({
        name: 'invalid',
        type: 'postgres',
        host: 'x',
        port: 70000,
        database: 'x',
        username: 'x',
      }),
    /Port/,
  );
  const reopened = createStore(directory);
  assert.equal(reopened.get(result.data.id).name, 'Postgres test');
  reopened.close();
  assert.equal(
    (
      await request(`/connections/${result.data.id}`, 'PUT', {
        name: 'Updated',
        type: 'sqlite',
        filename: join(directory, 'demo.sqlite'),
      })
    ).status,
    200,
  );
  assert.equal(
    (await request(`/connections/${result.data.id}`, 'DELETE', {})).status,
    200,
  );
});
test('engine changes require confirmation for every live session', async () => {
  const before = store.list();
  const connect = () => request('/connections/demo-sqlite/connect', 'POST', {});
  const values = { disabledEngines: ['sqlite'] };
  const save = (closeSessions, extra = {}) =>
    request('/settings', 'PUT', {
      values: { ...values, ...extra },
      collections: {},
      closeSessions,
    });
  const one = (await connect()).data.sessionId;
  const first = await save();
  assert.equal(first.status, 409);
  assert.deepEqual(first.data.affected, [{ id: one, type: 'sqlite' }]);
  const path = '/settings/disabledEngines';
  const put = (value) => request(path, 'PUT', { value });
  assert.equal((await put(['sqlite'])).status, 409);
  const two = (await connect()).data.sessionId;
  assert.equal((await save([one])).status, 409);
  assert.equal((await save([one, two], { userTimeout: -1 })).status, 400);
  assert.ok(sessions.get(one) && sessions.get(two));
  assert.deepEqual(store.getSettings().disabledEngines, []);
  assert.equal((await save([one, two])).status, 200);
  assert.ok(!sessions.get(one) && !sessions.get(two));
  assert.equal((await connect()).status, 400);
  const { type, filename } = store.get('demo-sqlite');
  for (const route of ['/databases/test', '/connections/test']) {
    const response = await request(route, 'POST', { type, filename });
    assert.equal(response.status, 400);
  }
  assert.deepEqual(store.list(), before);
  assert.equal((await put([])).status, 200);
});

test('connects to actual SQLite database and queries seed data', async () => {
  const connected = await request(
    '/connections/demo-sqlite/connect',
    'POST',
    {},
  );
  assert.equal(connected.status, 200);
  sessionId = connected.data.sessionId;
  const result = await request(`/sessions/${sessionId}/query`, 'POST', {
    sql: 'SELECT id, name, city FROM customers ORDER BY id;',
    limit: 100,
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.rows.length, 12);
  assert.deepEqual(
    result.data.columns.map((c) => c.name),
    ['id', 'name', 'city'],
  );
  assert.equal(result.data.rows[0][1], 'Anna Nováková');
});
test('row limit and duplicated column names preserve data', async () => {
  const result = await request(`/sessions/${sessionId}/query`, 'POST', {
    sql: 'SELECT id, id FROM customers ORDER BY id',
    limit: 3,
  });
  assert.equal(result.data.truncated, true);
  assert.equal(result.data.rows.length, 3);
  assert.deepEqual(result.data.rows[0], [1, 1]);
});

test('definition options validate before execution', async () => {
  const body = {
    schema: 'main',
    name: 'orders',
    type: 'TABLE',
    view: 'definition',
  };
  for (const definitionOptions of [
    null,
    [],
    { includeIndexes: 'yes' },
    { sql: 'DELETE FROM orders' },
  ]) {
    const invalid = await request(`/sessions/${sessionId}/details`, 'POST', {
      ...body,
      definitionOptions,
    });
    assert.equal(invalid.status, 400);
  }
  const valid = await request(`/sessions/${sessionId}/details`, 'POST', {
    ...body,
    definitionOptions: { includeIndexes: true },
  });
  assert.equal(valid.status, 200);
  assert.match(valid.data.definition, /CREATE INDEX idx_orders_customer/);
  const invalidView = await request(`/sessions/${sessionId}/details`, 'POST', {
    ...body,
    view: 'structure',
    definitionOptions: {},
  });
  assert.equal(invalidView.status, 400);
});

test('schema API validates names and sessions', async () => {
  const result = await request(`/sessions/${sessionId}/schemas`);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, []);
  for (const query of [
    'schema=',
    'schema=x&schema=y',
    'schema=' + 'x'.repeat(129),
    'type=',
    'type=TABLE&type=VIEW',
    'type=' + 'x'.repeat(129),
  ]) {
    assert.equal(
      (await request(`/sessions/${sessionId}/objects?${query}`)).status,
      400,
    );
  }
  assert.equal((await request('/sessions/missing/schemas')).status, 410);
});
test('empty SELECT keeps column metadata', async () => {
  const result = await request(`/sessions/${sessionId}/query`, 'POST', {
    sql: 'SELECT name FROM customers WHERE 1=0',
  });
  assert.equal(result.data.rows.length, 0);
  assert.equal(result.data.columns[0].name, 'name');
});
test('64-bit integers are returned without precision loss', async () => {
  const result = await request(`/sessions/${sessionId}/query`, 'POST', {
    sql: 'SELECT 9223372036854775807 AS big',
  });
  assert.equal(result.data.rows[0][0], '9223372036854775807');
});
test(
  'explorer includes tables, views, indexes and ' +
    'triggers with ' +
    'definitions',
  async () => {
    const catalog = await request(`/sessions/${sessionId}/objects`);
    const tables = await request(
      `/sessions/${sessionId}/objects?schema=main&type=TABLE`,
    );
    assert.deepEqual(
      tables.data,
      catalog.data.filter((o) => o.type === 'TABLE'),
    );
    for (const type of ['TABLE', 'VIEW', 'INDEX', 'TRIGGER'])
      assert.ok(catalog.data.some((o) => o.type === type));
    const customers = catalog.data.find((o) => o.name === 'customers');
    const details = await request(
      `/sessions/${sessionId}/details`,
      'POST',
      customers,
    );
    assert.equal(details.data.columns.length, 5);
    assert.equal(details.data.columns[0].primaryKey, true);
    assert.deepEqual(
      details.data.columns.map((c) => c.position),
      details.data.columns.map((_, index) => index + 1),
    );
    assert.equal(details.data.columns[0].nullable, false);
    assert.equal(details.data.definition, undefined);
    const definition = await request(`/sessions/${sessionId}/details`, 'POST', {
      ...customers,
      view: 'definition',
    });
    assert.match(definition.data.definition, /CREATE TABLE customers/);
    assert.equal(definition.data.columns, undefined);
    assert.equal(details.data.comment, null);
    assert.equal(details.data.commentsSupported, false);
    assert.equal(details.data.columns[0].comment, null);
    const trigger = await request(
      `/sessions/${sessionId}/details`,
      'POST',
      catalog.data.find((o) => o.type === 'TRIGGER'),
    );
    assert.match(trigger.data.definition, /CREATE TRIGGER/);
    assert.equal(
      (
        await request(`/sessions/${sessionId}/details`, 'POST', {
          schema: 'main',
          name: 'missing',
          type: 'TABLE',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request(`/sessions/${sessionId}/details`, 'POST', {
          ...customers,
          view: 'both',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request(`/sessions/${sessionId}/details`, 'POST', {
          ...customers,
          type: 'VIEW',
          view: 'indexes',
        })
      ).status,
      400,
    );
    const indexes = await request(`/sessions/${sessionId}/details`, 'POST', {
      ...customers,
      view: 'indexes',
    });
    assert.equal(indexes.status, 200);
    assert.ok(indexes.data.indexes.some((index) => index.unique));
    assert.equal(indexes.data.columns, undefined);
  },
);
test('read-only connection rejects writes and records SQL errors', async () => {
  const result = await request(`/sessions/${sessionId}/query`, 'POST', {
    sql: 'DELETE FROM customers WHERE id=1',
  });
  assert.equal(result.status, 400);
  assert.match(result.data.error, /readonly/i);
  const history = await request('/history');
  assert.equal(history.data[0].status, 'error');
  assert.match(history.data[0].sql, /DELETE/);
});
test(
  'rejects multiple SQLite statements instead of ' +
    'silently ignoring ' +
    'tail',
  async () => {
    const result = await request(`/sessions/${sessionId}/query`, 'POST', {
      sql: 'SELECT 1; SELECT 2;',
    });
    assert.equal(result.status, 400);
    assert.match(result.data.error, /jeden SQL/);
    const valid = await request(`/sessions/${sessionId}/query`, 'POST', {
      sql: 'SELECT 1; -- trailing comment\n /* comment */',
    });
    assert.equal(valid.status, 200);
  },
);
test('writable profile commits DDL and DML, including triggers', async () => {
  const profile = await request('/connections', 'POST', {
    name: 'Writable',
    type: 'sqlite',
    filename: join(directory, 'demo.sqlite'),
    readOnly: false,
  });
  const connected = await request(
    `/connections/${profile.data.id}/connect`,
    'POST',
    {},
  );
  const id = connected.data.sessionId;
  assert.equal(
    (
      await request(`/sessions/${id}/query`, 'POST', {
        sql: 'CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request(`/sessions/${id}/query`, 'POST', {
        sql:
          'CREATE TRIGGER note_insert AFTER INSERT ON notes BEGIN INSERT ' +
          "INTO activity_log(action) VALUES ('note added'); END;",
      })
    ).status,
    200,
  );
  const insert = await request(`/sessions/${id}/query`, 'POST', {
    sql: "INSERT INTO notes(body) VALUES ('hello')",
  });
  assert.equal(insert.data.rowCount, 1);
  const run = async (sql, limit) => {
    const result = await request(`/sessions/${id}/query`, 'POST', {
      sql,
      limit,
    });
    assert.equal(result.status, 200);
    const log = await request(`/sessions/${id}/activity/history?limit=1`);
    const entry = log.data.entries[0];
    assert.equal(entry.sql, sql);
    return entry;
  };
  const added = await run("INSERT INTO notes(body) VALUES ('a'), ('b')");
  assert.equal(added.rowCount, 2);
  const ddl = await run('CREATE INDEX by_body ON notes(body)');
  assert.equal(ddl.rowCount, undefined);
  const limited = await run('SELECT * FROM notes', 2);
  assert.equal(limited.rowCount, 2);
  assert.equal(limited.moreRows, true);
  const updated = await run("/* write */ UPDATE notes SET body='x' WHERE id>1");
  assert.equal(updated.rowCount, 2);
  const deleted = await run('DELETE FROM notes WHERE id>1');
  assert.equal(deleted.rowCount, 2);
  const empty = await run('DELETE FROM notes WHERE id>1');
  assert.equal(empty.rowCount, 0);
  const groups = await request(`/sessions/${id}/activity/groups`);
  const group = groups.data.entries.find((item) => item.sql === empty.sql);
  assert.equal(group.rowCount, 0);
  const runs = await request(
    `/sessions/${id}/activity/groups/${group.id}/runs`,
  );
  assert.deepEqual(
    runs.data.entries.map((item) => item.rowCount),
    [0, 2],
  );
  const persisted = await request(`/sessions/${sessionId}/query`, 'POST', {
    sql: 'SELECT body FROM notes',
  });
  assert.deepEqual(persisted.data.rows, [['hello']]);
  await request(`/connections/${profile.data.id}`, 'DELETE', {});
  assert.equal(
    (await request(`/sessions/${id}/query`, 'POST', { sql: 'SELECT 1' }))
      .status,
    410,
  );
});
test('database names are unique across engines on save', async () => {
  const url = '/databases';
  const data = {
    name: 'Unique DB',
    type: 'postgres',
    host: 'localhost',
    port: 5432,
    database: 'test',
  };
  const create = (item) => request(url, 'POST', item);
  const first = (await create(data)).data.database;
  const second = (await create({ ...data, name: 'Unique DB (1)' })).data
    .database;
  try {
    const conflict = { ...data, type: 'oracle', name: ' UNIQUE db ' };
    assert.equal((await create(conflict)).status, 409);
    const edit = (item) => request(url + '/' + second.id, 'PUT', item);
    assert.equal((await edit(data)).status, 409);
    assert.equal((await edit(second)).status, 200);
  } finally {
    for (const item of [first, second])
      await request(url + '/' + item.id, 'DELETE');
  }
});

test('queries and exports use isolated worksheet transactions', async () => {
  const profile = await request('/connections', 'POST', {
    name: 'Isolated editors',
    type: 'sqlite',
    filename: join(directory, 'demo.sqlite'),
    readOnly: false,
    autoCommit: true,
  });
  const connected = await request(
    `/connections/${profile.data.id}/connect`,
    'POST',
    {},
  );
  const path = '/sessions/' + connected.data.sessionId;
  const run = (worksheetId, sql, autoCommit, readOnly) =>
    request(path + '/query', 'POST', {
      worksheetId,
      sql,
      autoCommit,
      readOnly,
    });
  const read = 'SELECT n FROM worksheet_test ORDER BY n';
  const insert = 'INSERT INTO worksheet_test VALUES (1)';
  try {
    assert.equal((await run(1, 'CREATE TABLE worksheet_test(n)')).status, 200);
    assert.equal((await run(1, insert, false)).data.transactionActive, true);
    assert.equal((await run(1, read, false, true)).status, 400);
    assert.equal((await run(2, read, false, 'true')).status, 400);
    assert.equal((await run(2, insert, true, true)).status, 400);
    assert.deepEqual((await run(2, read, false, true)).data.rows, []);
    assert.equal((await run(1, 'BAD SQL', false)).data.transactionActive, true);
    assert.equal((await run(1, read, true)).status, 400);
    assert.deepEqual((await run(2, read, true)).data.rows, []);
    assert.deepEqual((await run(3, read, false)).data.rows, []);
    assert.deepEqual((await run(1, read, false)).data.rows, [[1]]);
    const exported = await request(path + '/export', 'POST', {
      worksheetId: 1,
      sql: read,
    });
    assert.deepEqual(exported.data.rows, [[1]]);
    assert.equal((await run(1, 'COMMIT', false)).data.transactionActive, false);
    assert.deepEqual((await run(2, read)).data.rows, [[1]]);
    await run(2, insert, true);
    await run(1, insert, false);
    await run(1, 'ROLLBACK', false);
    assert.deepEqual((await run(3, read)).data.rows, [[1], [1]]);
    await run(1, insert, false);
    const closed = await request(path + '/worksheets/1', 'DELETE');
    assert.equal(closed.status, 200);
    assert.deepEqual((await run(1, read)).data.rows, [[1], [1]]);
    assert.equal((await run(0, insert, false)).status, 400);
    assert.equal((await run(2, insert, 'false')).status, 400);
    const denied = await request(`/sessions/${sessionId}/query`, 'POST', {
      sql: insert,
      worksheetId: 1,
      autoCommit: true,
    });
    assert.equal(denied.status, 400);
  } finally {
    await request(`/connections/${profile.data.id}`, 'DELETE', {});
  }
});
test('blocks requests from foreign browser origins', async () => {
  const response = await fetch(`${base}/connections`, {
    headers: { Origin: 'https://example.com' },
  });
  assert.equal(response.status, 403);
  const rebindStatus = await new Promise((resolve, reject) => {
    http
      .get(
        `${base}/connections`,
        { headers: { Host: 'evil.example' } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      )
      .on('error', reject);
  });
  assert.equal(rebindStatus, 403);
});
test('disconnect expires session and history can be cleared', async () => {
  await request(`/sessions/${sessionId}`, 'DELETE', {});
  assert.equal(
    (await request(`/sessions/${sessionId}/query`, 'POST', { sql: 'SELECT 1' }))
      .status,
    410,
  );
  await request('/history', 'DELETE', {});
  assert.deepEqual((await request('/history')).data, []);
});
test('CSV escapes formula cells, delimiters, quotes and nulls', () => {
  const csv = toCsv([{ name: 'value' }], [['=SUM(A1)'], ['a"b;c'], [null]]);
  assert.equal(csv, '\uFEFF"value"\r\n"\'=SUM(A1)"\r\n"a""b;c"\r\n""');
  assert.equal(
    tableQuery({ schema: 'strange"schema', name: 'table name' }),
    'SELECT *\nFROM "strange""schema"."table name";',
  );
});
test('active sessions use separate system and user limits', async () => {
  const options = { ...queryDefaults, userTimeout: 0, systemTimeout: 1 };
  const live = createSessions({ getSettings: () => options });
  try {
    const id = await live.open(store.get('demo-sqlite'), '');
    function timer() {
      const pending = live.get(id).pending;
      return [...pending.values()][0].timer;
    }
    const query = live.call(id, 'execute', 'SELECT 1', 1);
    assert.ok(!timer());
    await query;
    const catalog = live.call(id, 'objects');
    assert.ok(timer());
    await catalog;
    options.systemTimeout = 0;
    options.userTimeout = 1;
    const next = live.call(id, 'objects');
    assert.ok(!timer());
    await next;
    await assert.rejects(
      live.call(
        id,
        'execute',
        'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n) ' +
          'SELECT sum(x) FROM n',
        100,
      ),
      /časový limit/,
    );
    assert.equal(live.get(id), undefined);
  } finally {
    await live.shutdown();
  }
});

test(
  'query timeout terminates native SQLite work ' +
    'while API remains ' +
    'responsive',
  async () => {
    const shortSessions = createSessions({ timeout: 50 });
    const id = await shortSessions.open(store.get('demo-sqlite'), '');
    await assert.rejects(
      shortSessions.call(
        id,
        'execute',
        'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n) ' +
          'SELECT sum(x) FROM n',
        100,
      ),
      /časový limit/,
    );
    assert.equal(shortSessions.get(id), undefined);
    assert.equal((await request('/health')).status, 200);
    await shortSessions.shutdown();
  },
);
