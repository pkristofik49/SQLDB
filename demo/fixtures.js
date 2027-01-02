import { settingsDefaults, listDefaults } from '../shared/settings-defaults.js';
import { builtins, palettes } from '../shared/themes.js';
import { translate } from '../shared/i18n.js';

const params = new URL(document.baseURI).searchParams;
const scene = params.get('preview');
const state = params.get('state');
const databases = ['oracle', 'postgres', 'sqlite'].map((type, i) => ({
  id: 'db' + i,
  type,
  name: ['Atlas', 'Warehouse', 'Sandbox'][i],
  color: ['green', 'blue', 'green'][i],
  host: 'demo.invalid',
  port: i ? 5432 : 1521,
  database: 'FREEPDB1',
  filename: '/demo/sample.sqlite',
  oracleMode: 'thick',
  oracleConnectionType: 'tns',
  oracleTnsAlias: 'ATLAS',
  oracleConfigDir: '/demo/network',
  oracleClientLibDir: '/demo/client',
  categoryId: '1',
  locationId: '1',
  groupId: 'g',
}));
const profiles = databases.map((db, i) => ({
  ...db,
  id: i ? 'user' + i : 'demo-sqlite',
  databaseId: db.id,
  databaseName: db.name,
  username: i ? 'analyst' : 'sales',
  userLabel: i ? 'analyst' : 'sales',
  hasSavedPassword: true,
  autoCommit: false,
  readOnly: i !== 0,
}));
profiles.push({
  ...profiles[0],
  id: 'proxy',
  parentUserId: profiles[0].id,
  proxySchema: 'REPORTS',
  name: 'sales[REPORTS]',
});
const fileLocations = [];
const projects = [
  {
    id: 'p',
    name: 'Atlas',
    patch: 'DEMO-42',
    directory: '/demo',
    gitDirectory: '/demo/atlas',
    gitUrl: 'https://example.invalid/atlas.git',
    accounts: [profiles[0]],
    connectionIds: [profiles[0].id],
  },
];
const folders = [{ id: 'g', name: 'Demo' }];
const settings = {
  ...settingsDefaults,
  defaultWorksheetDirectory: '/demo/worksheets',
};
for (const [key, names] of Object.entries(listDefaults)) {
  settings[key] = names.map((name, i) => ({ name, id: String(i + 1) }));
}
const libraries = {
  themes: structuredClone(builtins),
  palettes: structuredClone(palettes),
};
const objects = [
  'TABLE CUSTOMERS',
  'TABLE ORDERS',
  'TABLE PRODUCTS',
  'VIEW SALES_TOTAL',
  'INDEX IX_ORDERS',
  'TRIGGER ORDERS_AUDIT',
  'PACKAGE PKG_SALES',
  'PACKAGE BODY PKG_SALES',
  'FUNCTION GET_TOTAL',
  'PROCEDURE POST_ORDER',
  'SEQUENCE ORDER_SEQ',
  'SYNONYM SALES_REPORT',
].map((entry, i) => {
  const words = entry.split(' ');
  return {
    schema: 'SALES',
    name: words.pop(),
    type: words.join(' '),
    status: i === 7 ? 'INVALID' : 'VALID',
  };
});
const columns = ['ID', 'NAME', 'EMAIL', 'CITY', 'CREATED_AT'].map(
  (name, i) => ({
    name,
    position: i + 1,
    type: i === 0 ? 'NUMBER' : i === 4 ? 'DATE' : 'VARCHAR2',
    nullable: i > 1,
    primaryKey: i === 0,
    comment: i === 0 ? 'Customer ID' : null,
  }),
);
const rows = Array.from({ length: 64 }, (_, i) => {
  const name = ['Anna Nováková', 'Adam Černý', 'Pavel Malý', 'Eva Veselá'][
    i % 4
  ];
  return [
    i + 1,
    name,
    i % 5 ? 'sales' + i + '@example.invalid' : null,
    ['Praha', 'Olomouc', 'Brno', 'Ostrava'][i % 4],
    '2026-12-01 10:15:00',
  ];
});
const sql = 'SELECT id, name, city FROM customers ORDER BY id';
const definition = (name, schema = 'SALES') =>
  'CREATE TABLE ' +
  name +
  ' (\n  ID NUMBER PRIMARY KEY,\n  NAME VARCHAR2(' +
  (schema === 'SALES' ? 120 : 80) +
  ')\n);';
const log = {
  id: 'log1',
  sql,
  connectionId: 'demo-sqlite',
  connectionName: 'Atlas',
  status: 'success',
  rowCount: 64,
  duration: 24,
  createdAt: new Date().toISOString(),
};
const history = [log];
const entry = {
  ...log,
  id: '1',
  sequence: 1,
  revision: 1,
  source: 'user',
  state: 'success',
  startedAt: Date.now() - 4000,
  finishedAt: Date.now() - 3976,
  binds: [],
  runCount: 1,
  durationMs: 24,
};
const monitor = ['SQLDB', 'Batch', 'SQLDB', 'ETL'].map((program, i) => ({
  sid: 210 + i,
  serial_no: 42 + i,
  username: i === 1 ? 'REPORTS' : 'SALES',
  schemaname: 'SALES',
  status: i % 2 ? 'INACTIVE' : 'ACTIVE',
  program,
  machine: 'demo-' + i,
  sql_id: 'abc123demo456',
  statement_text: sql,
  sql_text: sql,
  executions: 12,
  elapsed_time: 654300,
  rows_processed: 64,
}));
const plan = ['SELECT STATEMENT', 'SORT ORDER BY', 'TABLE ACCESS FULL'].map(
  (operation, id) => ({
    operation,
    id,
    depth: id,
    sql_id: monitor[0].sql_id,
    child_number: 0,
    plan_hash_value: 153781,
    object_name: id === 2 ? 'CUSTOMERS' : '',
    cost: 4,
    cardinality: 64,
  }),
);
export function activityStream() {
  const target = new EventTarget();
  const timer = setTimeout(() => {
    target.onopen?.();
    target.dispatchEvent(
      new MessageEvent('activity', {
        data: JSON.stringify({
          current: null,
          last: entry,
          count: 1,
          groupCount: 1,
        }),
      }),
    );
  }, 30);
  target.close = () => clearTimeout(timer);
  return target;
}
function update(list, id, method, body) {
  const pos = list.findIndex((i) => i.id === id);
  if (method === 'DELETE') {
    if (pos >= 0) list.splice(pos, 1);
    return { affectedIds: [id] };
  }
  const item = { ...list[pos], ...body, id: id || crypto.randomUUID() };
  delete item.password;
  if (pos >= 0) list[pos] = item;
  else list.push(item);
  return item;
}
function save({ values, collections }) {
  Object.assign(settings, values);
  const appearance = {};
  for (const [key, diff] of Object.entries(collections)) {
    const list =
      libraries[key] ??
      settings[
        key === 'categories' ? 'databaseCategories' : 'databaseLocations'
      ];
    for (const id of diff.remove) update(list, id, 'DELETE');
    for (const item of diff.save) update(list, item.id, 'PUT', item);
    if (libraries[key]) appearance[key] = { themes: list, id: diff.selected };
  }
  return { settings, appearance };
}
function answer(path, params, method, body, empty) {
  const [, area, id, action, child] = path.split('/');
  if (area === 'settings') {
    if (method === 'PUT') return save(body);
    if (params.has('overview'))
      return {
        stored: [],
        startup: {
          PORT: { value: 3001, initial: 3001 },
          SQLDB_DATA_DIR: { value: '/demo', initial: '/demo' },
        },
      };
    return settings;
  }
  if (area === 'health') return { ok: true };
  if (area === 'themes' || area === 'palettes') return libraries[area];
  if (area === 'history') {
    if (method === 'DELETE') history.splice(0);
    return history;
  }
  if (area === 'worksheet-files')
    return { revision: crypto.randomUUID(), filePath: '/demo/' + id };
  if (area === 'oracle')
    return { aliases: ['ATLAS', 'REPORTS'], configDir: '/demo/network' };
  if (area === 'database-groups')
    return id || method !== 'GET' ? update(folders, id, method, body) : folders;
  if (area === 'databases') {
    if (id === 'test')
      return body.type === 'sqlite'
        ? { method: 'sqlite', status: 'valid' }
        : { method: 'tcp' };
    if (action === 'status') return { connected: false };
    if (!id && method === 'GET') return databases;
    if (action === 'users') {
      const db = databases.find((d) => d.id === id);
      return {
        profile: update(profiles, child, method, {
          ...db,
          ...body,
          databaseId: id,
          databaseName: db.name,
          hasSavedPassword: true,
        }),
      };
    }
    const database = update(databases, id, method, body);
    if (method === 'DELETE') {
      const ids = profiles.filter((p) => p.databaseId === id).map((p) => p.id);
      for (const key of ids) update(profiles, key, method);
      return { affectedIds: ids };
    }
    for (const profile of profiles) {
      if (profile.databaseId !== id) continue;
      profile.databaseName = database.name;
      if (!profile.proxySchema) profile.name = database.name;
    }
    return { database };
  }
  if (area === 'connections') {
    if (!id) return profiles;
    if (id === 'test') return { ok: true };
    if (action === 'connect')
      return {
        profile: profiles.find((p) => p.id === id),
        sessionId: 's-' + id,
        schema: 'SALES',
      };
    if (action === 'reveal-password') return { password: 'demo' };
    if (action === 'change-password') return { changed: true };
    if (action === 'proxies')
      return {
        profile: update(profiles, child, method, {
          ...profiles.find((p) => p.id === id),
          parentUserId: id,
          proxySchema: body.schema || body.schemas?.[0],
          ...body,
        }),
      };
    if (method === 'DELETE') return update(profiles, id, method);
  }
  if (area === 'locations' && action !== 'files') {
    if (method === 'GET') return fileLocations;
    if (method === 'POST') {
      const key = body.name.trim().normalize().toLowerCase();
      if (
        key === 'sqldb' ||
        fileLocations.some(
          (item) => item.name.normalize().toLowerCase() === key,
        )
      )
        throw Error(translate('cs', 'fileLocations.duplicate'));
    }
    return update(fileLocations, id, method, body);
  }
  if (area === 'projects' || area === 'locations') {
    if (id === 'directories' || id === 'directory') {
      const directory = body.path || '/demo';
      if (body.action === 'create')
        return { directory: directory + '/' + body.name };
      return {
        directory,
        root: '/demo',
        parent: '/demo',
        folders: ['sql', 'scripts'].map((name) => ({
          name,
          path: directory + '/' + name,
        })),
        files: body.files
          ? [{ name: 'sample.sqlite', path: '/demo/sample.sqlite' }]
          : [],
      };
    }
    if (action === 'files') {
      if (body.editor)
        return {
          sql: sql + ';',
          file: 'demo-' + body.path.replaceAll('/', '-'),
          filePath: '/demo/' + body.path,
          fileName: body.path.split('/').pop(),
          revision: 'demo',
        };
      if (body.read) return { text: sql + ';' };
      return {
        entries: empty
          ? []
          : [
              ...(!body.path ? [{ name: 'schema', folder: true }] : []),
              { name: 'customers.sql', folder: false },
              { name: 'orders.sql', folder: false },
            ],
      };
    }
    if (action || id === 'test-git')
      return { repository: true, branch: 'feature/DEMO-42', matches: true };
    if (!id && method === 'GET') return projects;
    return update(projects, id, method, {
      ...body,
      accounts: profiles.filter((p) => body.connectionIds?.includes(p.id)),
    });
  }
  if (area !== 'sessions') throw Error('Demo: ' + path);
  if (!action || action === 'worksheets') return { ok: true };
  if (action === 'schemas') return ['SALES', 'REPORTS'];
  if (action === 'objects') {
    const schema = params.get('schema') || 'SALES';
    return empty
      ? []
      : objects
          .filter((o) => !params.get('type') || o.type === params.get('type'))
          .map((o) => ({ ...o, schema }));
  }
  if (action === 'details')
    return {
      columns,
      definition: definition(body.name),
      comment: 'Demo · Atlas',
      triggers: [objects[5]],
      indexes: [objects[4]],
    };
  if (action === 'object-action') {
    for (const item of body.objects) {
      const index = objects.findIndex(
        (o) => o.name === item.name && o.type === item.type,
      );
      if (index < 0) continue;
      if (body.action === 'drop') objects.splice(index, 1);
      else objects[index].status = 'VALID';
    }
    return {
      results: body.objects.map(() => ({ ok: true })),
      backup: body.action === 'drop' ? '/demo/backup/example.sql' : null,
    };
  }
  if (action === 'compare')
    return body.names.map((name) => ({
      name,
      columns,
      definition: definition(name, body.schema),
    }));
  if (action === 'monitor')
    return { rows: empty ? [] : body.view === 'plan' ? plan : monitor };
  if (action === 'activity')
    return { entries: [entry], count: 1, runCount: 1, matchingCount: 1 };
  if (action === 'utplsql') {
    if (body.action === 'source')
      return [{ line: 1, text: 'PACKAGE BODY PKG_SALES AS' }];
    if (body.action === 'list')
      return empty
        ? []
        : [
            {
              suite: 'TEST_SALES',
              test_name: 'TOTAL',
              description: 'Order total',
            },
          ];
    return {
      junit:
        '<testsuites><testsuite name="TEST_SALES">' +
        '<testcase name="TOTAL" time="0.04"/></testsuite></testsuites>',
      coverage:
        '<coverage><file path="PACKAGE BODY SALES.PKG_SALES">' +
        '<lineToCover lineNumber="1" covered="true"/></file></coverage>',
    };
  }
  if (action === 'export-key') return { keys: ['ID'] };
  if (action === 'query' || action === 'export') {
    const result = empty ? [] : rows.slice(0, body.limit ?? rows.length);
    const current = {
      ...log,
      id: crypto.randomUUID(),
      sql: body.sql,
      rowCount: result.length,
    };
    if (action === 'query') history.unshift(current);
    const lob = scene === 'results';
    return {
      columns: lob ? [...columns, { name: 'NOTES', type: 'CLOB' }] : columns,
      rows: lob ? result.map((row) => [...row, sql.repeat(8)]) : result,
      rowCount: result.length,
      duration: 24,
      log: current,
      dbmsOutput: { lines: ['Order 1482', 'Total: 125.90', 'OK'] },
    };
  }
  throw Error('Demo: ' + path);
}
export async function demoRequest(url, options) {
  const { pathname, searchParams } = new URL(url, document.baseURI);
  const path = pathname.slice(4);
  const body = JSON.parse(options.body ?? '{}');
  const target = {
    editor: 'query',
    results: 'query',
    sessions: 'monitor',
    explorer: 'objects',
    files: 'files',
    tests: 'utplsql',
  }[scene];
  const sample = target && path.endsWith('/' + target);
  if (sample && state === 'slow') await new Promise((r) => setTimeout(r, 2400));
  try {
    if (sample && state === 'error') throw Error('DEMO · ORA-01013');
    const data = answer(
      path,
      searchParams,
      options.method || 'GET',
      body,
      sample && state === 'empty',
    );
    return Response.json(data);
  } catch (error) {
    return Response.json({ error: error.message }, { status: 400 });
  }
}
