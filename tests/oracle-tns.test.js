import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { oracleConfigDir, listOracleTnsAliases } from '../server/oracle/tns.js';
import { connectOracle } from '../server/oracle/connection.js';
import { createStore, validateProfile } from '../server/store.js';
import { sameCredentialTarget } from '../server/credentials.js';
import { connectionTarget } from '../client/workspace.js';
import { createApp } from '../server/app.js';

const tns = {
  name: 'Production',
  type: 'oracle',
  oracleMode: 'thick',
  oracleConnectionType: 'tns',
  oracleTnsAlias: 'PROD',
  username: 'GATEWAY',
};
const contents =
  '# Test aliases, not credentials\n' +
  'PROD, PROD_ALT = (DESCRIPTION=(ADDRESS=(PROTOCOL=TCPS)' +
  '(HOST=db.test)(PORT=2484))(CONNECT_DATA=(SERVICE_NAME=service)))\n' +
  'REPORTING = (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)' +
  '(HOST=reports.test)(PORT=1521))(CONNECT_DATA=(SERVICE_NAME=reports)))\n';
function fixture(context) {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-tns-'));
  const cleanup = [];
  context.after(async () => {
    for (const close of cleanup) await close();
    rmSync(directory, { recursive: true, force: true });
  });
  function config(path) {
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, 'tnsnames.ora'), contents, 'utf8');
    return path;
  }
  return { directory, config, cleanup };
}

test('TNS lookup honors path precedence', (context) => {
  const { directory, config } = fixture(context);
  const explicit = config(join(directory, 'explicit'));
  const environment = config(join(directory, 'environment'));
  const client = join(directory, 'instantclient');
  const clientConfig = config(join(client, 'network', 'admin'));
  assert.equal(
    oracleConfigDir(
      { oracleConfigDir: explicit, oracleClientLibDir: client },
      { TNS_ADMIN: environment },
    ),
    explicit,
  );
  assert.equal(
    oracleConfigDir({ oracleClientLibDir: client }, { TNS_ADMIN: environment }),
    environment,
  );
  assert.equal(
    oracleConfigDir({ oracleClientLibDir: client }, {}),
    clientConfig,
  );
  assert.equal(
    oracleConfigDir(
      {
        oracleConfigDir: join(explicit, 'tnsnames.ora'),
      },
      {},
    ),
    explicit,
  );
  const home = join(directory, 'full-client');
  const homeConfig = config(join(home, 'network', 'admin'));
  assert.equal(
    oracleConfigDir({ oracleClientLibDir: join(home, 'bin') }, {}),
    homeConfig,
  );
  assert.equal(oracleConfigDir({}, { ORACLE_HOME: home }), homeConfig);
  assert.equal(oracleConfigDir({}, {}), undefined);
});

test('Oracle parser lists TNS aliases', async (context) => {
  const { directory, config } = fixture(context);
  const configDir = config(join(directory, 'admin'));
  const result = await listOracleTnsAliases({ oracleConfigDir: configDir });
  assert.deepEqual(result, {
    configDir,
    aliases: ['PROD', 'PROD_ALT', 'REPORTING'],
  });
  await assert.rejects(
    () =>
      listOracleTnsAliases({
        oracleConfigDir: join(directory, 'missing'),
      }),
    /tnsnames\.ora/,
  );
  await assert.rejects(
    () => listOracleTnsAliases({}, undefined, {}),
    /tnsnames\.ora/,
  );
  await assert.rejects(
    () => listOracleTnsAliases({ oracleConfigDir: 42 }),
    /konfiguraci Oracle/,
  );
});

test('Thick binds TNS config before login', async (context) => {
  const { directory, config } = fixture(context);
  const configDir = config(join(directory, 'admin'));
  const calls = [];
  await connectOracle(
    {
      ...tns,
      oracleClientLibDir: directory,
      oracleConfigDir: configDir,
      proxySchema: 'HR',
    },
    ' parent password ',
    {
      initOracleClient(options) {
        calls.push(['init', options]);
      },
      async getConnection(options) {
        calls.push(['login', options]);
      },
    },
  );
  assert.deepEqual(calls, [
    ['init', { libDir: directory, configDir }],
    [
      'login',
      {
        user: 'GATEWAY[HR]',
        password: ' parent password ',
        connectString: 'PROD',
      },
    ],
  ]);
});

test('Thin passes TNS config without client init', async (context) => {
  const { directory } = fixture(context);
  await connectOracle(
    { ...tns, oracleMode: 'thin', oracleConfigDir: directory },
    'secret',
    {
      initOracleClient() {
        assert.fail('Thin must not load a client');
      },
      async getConnection(options) {
        assert.deepEqual(options, {
          user: 'GATEWAY',
          password: 'secret',
          configDir: directory,
          connectString: 'PROD',
        });
      },
    },
  );
});

test('TNS validation preserves legacy connection identities', () => {
  const legacy = {
    name: 'Legacy',
    type: 'oracle',
    host: 'db.test',
    port: 1521,
    database: 'SERVICE',
    username: 'USER',
    ssl: false,
  };
  const basic = validateProfile(legacy);
  assert.equal(sameCredentialTarget(legacy, basic), true);
  assert.equal(connectionTarget(legacy), connectionTarget(basic));
  const profile = validateProfile({
    ...tns,
    host: 'ignored',
    database: 'old',
    port: -1,
    ssl: true,
    oracleTnsAlias: ' PROD.EXAMPLE ',
  });
  assert.equal(profile.oracleTnsAlias, 'PROD.EXAMPLE');
  assert.equal(profile.host, '');
  assert.equal(profile.database, '');
  assert.equal(profile.ssl, false);
  for (const alias of [
    '',
    'tcp://db.test/service',
    '(DESCRIPTION=bad)',
    'PROD?option=value',
    'X\nY',
  ])
    assert.throws(() => validateProfile({ ...tns, oracleTnsAlias: alias }));
  assert.throws(() => validateProfile({ ...tns, oracleConnectionType: 'bad' }));
  assert.throws(() => validateProfile({ ...tns, oracleConfigDir: {} }));
  for (const changed of [
    { oracleTnsAlias: 'OTHER' },
    { oracleConfigDir: 'other-dir' },
    { oracleClientLibDir: 'other-client' },
    { oracleMode: 'thin' },
    { oracleConnectionType: 'basic' },
  ]) {
    assert.equal(
      sameCredentialTarget(profile, { ...profile, ...changed }),
      false,
    );
    assert.notEqual(
      connectionTarget(profile),
      connectionTarget({ ...profile, ...changed }),
    );
  }
});

test('TNS changes isolate users and saved secrets', (context) => {
  const { directory, cleanup } = fixture(context);
  const store = createStore(directory);
  cleanup.push(() => store.close());
  const database = store.saveDatabase(tns).database;
  const user = store.saveUser(database.id, { username: 'GATEWAY' }, undefined, {
    savePassword: true,
    password: 'secret',
  });
  const proxy = store.addProxy(user.id, { schema: 'HR' });
  const other = store.saveDatabase({
    ...tns,
    name: 'Other TNS',
    oracleTnsAlias: 'OTHER',
  }).database;
  store.saveUser(other.id, { username: 'GATEWAY' });
  assert.equal(store.listDatabases().length, 2);
  store.saveDatabase({ ...database, oracleTnsAlias: 'RENAMED' }, database.id);
  assert.equal(store.get(proxy.id).oracleTnsAlias, 'RENAMED');
  assert.equal(store.get(proxy.id).hasSavedPassword, false);
  store.saveDatabase(
    {
      ...database,
      oracleConnectionType: 'basic',
      host: 'db.test',
      port: 1521,
      database: 'SERVICE',
    },
    database.id,
  );
  assert.equal(store.get(proxy.id).oracleConnectionType, 'basic');
  assert.equal(store.get(proxy.id).oracleTnsAlias, '');
  assert.equal(store.get(proxy.id).oracleConfigDir, '');
  store.saveCredentials(proxy.id, { savePassword: true, password: 'new' });
  assert.equal(store.getPassword(proxy.id), 'new');
  assert.equal(store.get(user.id).host, 'db.test');
});

test('alias API returns names and directory', async (context) => {
  const { directory, config, cleanup } = fixture(context);
  const configDir = config(join(directory, 'admin'));
  const store = createStore(directory);
  const server = createApp(store, {}, { serveStatic: false }).listen(
    0,
    '127.0.0.1',
  );
  await new Promise((resolve) => server.once('listening', resolve));
  cleanup.push(async () => {
    await new Promise((resolve) => server.close(resolve));
    store.close();
  });
  const response = await fetch(
    `http://127.0.0.1:${server.address().port}/api/oracle/tns-aliases`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oracleConfigDir: configDir }),
    },
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(Object.keys(data).sort(), ['aliases', 'configDir']);
  assert.deepEqual(data.aliases, ['PROD', 'PROD_ALT', 'REPORTING']);
  assert.ok(!JSON.stringify(data).includes('db.test'));
});
