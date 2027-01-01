import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createStore } from '../server/store.js';
import { connectOracle } from '../server/oracle/connection.js';

const targets = new Map([
  ['19c', ['sqldb-oracle19', 1521, 'ORCLPDB1']],
  ['26ai', ['sqldb-oracle26', 1522, 'FREEPDB1']],
]);
const version = process.argv[2];
if (!targets.has(version)) throw new Error('Expected 19c or 26ai');
const [container, port, database] = targets.get(version);
const host = '127.0.0.1';
const name = 'Oracle ' + version + ' Local';
const accountNames = ['SQLDB_APP', 'SQLDB_REPORT', 'SQLDB_PROXY'];

function sqlplus(sql) {
  const input = `whenever sqlerror exit failure rollback
whenever oserror exit failure rollback
set echo off verify off define off feedback off heading off pagesize 0
alter session set container=${database};
${sql}
exit success
`;
  const result = spawnSync(
    'docker',
    ['exec', '-i', container, 'sqlplus', '-L', '-s', '/', 'as', 'sysdba'],
    { input, encoding: 'utf8', timeout: 120000, windowsHide: true },
  );
  // SQL*Plus can echo statements containing account passwords on errors.
  if (result.error) throw result.error;
  const codes = result.stdout.match(/(?:ORA|SP2)-\d+/g);
  if (result.status !== 0 || codes)
    throw new Error('Oracle setup failed ' + (codes?.join(', ') || container));
  return result.stdout.trim();
}

function initialize(store, db) {
  const existing = sqlplus(`
    select count(*) from dba_users
    where username in ('SQLDB_APP','SQLDB_REPORT','SQLDB_PROXY');
  `);
  if (existing !== '0') throw new Error('Existing demo users, refusing setup');
  const passwords = accountNames.map(
    () => 'Dev9' + randomBytes(12).toString('hex'),
  );
  const users = accountNames.map((username, i) =>
    store.saveUser(
      db.id,
      { username, readOnly: i !== 0, autoCommit: false },
      undefined,
      { savePassword: true, password: passwords[i] },
    ),
  );
  store.addProxy(users[2].id, { schema: 'SQLDB_REPORT' });
  const demo = readFileSync(
    new URL('../oracle/demo.sql', import.meta.url),
    'utf8',
  );
  sqlplus(`
    create user sqldb_app identified by "${passwords[0]}"
      default tablespace users quota 100m on users;
    create user sqldb_report identified by "${passwords[1]}";
    create user sqldb_proxy identified by "${passwords[2]}";
    grant create session,create table,create view,create synonym,
      create procedure,create sequence,create trigger to sqldb_app;
    grant create session,create view to sqldb_report;
    grant create session to sqldb_proxy;
    alter user sqldb_report grant connect through sqldb_proxy;
    connect sqldb_app/"${passwords[0]}"@//localhost:1521/${database}
${demo}
    connect sqldb_report/"${passwords[1]}"@//localhost:1521/${database}
    create view city_sales as
      select c.city,sum(o.amount) total
      from sqldb_app.customers c join sqldb_app.orders o on c.id=o.customer_id
      group by c.city;
  `);
  sqlplus('create public synonym sqldb_customers for sqldb_app.customers;');
}

async function verify(store, profile) {
  const connection = await connectOracle(
    profile,
    store.getPassword(profile.id),
  );
  try {
    const { rows } = await connection.execute(`
      select user,sys_context('USERENV','PROXY_USER'),
        sys_context('USERENV','CON_NAME') from dual
    `);
    if (rows[0][2] !== database) throw new Error('Unexpected PDB');
    console.log(...rows[0]);
    if (profile.username === 'SQLDB_APP') {
      const result = await connection.execute(`
        select (select count(*) from customers),
          (select count(*) from orders),sales.outstanding from dual
      `);
      console.log('Customers, orders, outstanding', ...result.rows[0]);
    }
    if (profile.proxySchema || profile.username === 'SQLDB_REPORT')
      console.log(
        'Cities',
        (await connection.execute('select count(*) from city_sales'))
          .rows[0][0],
      );
  } finally {
    await connection.close();
  }
}

function profile(store) {
  const find = () => store.listDatabases().find((d) => d.name === name);
  if (!find()) {
    const category = store
      .getSettings()
      .databaseCategories.find((c) => c.name === 'DEV');
    if (!category) throw new Error('Missing DEV category');
    store.saveDatabase({
      name,
      type: 'oracle',
      host,
      port,
      database,
      categoryId: category.id,
      color: 'blue',
    });
  }
  const db = find();
  if (
    db.host !== host ||
    db.port !== port ||
    db.database !== database ||
    db.type !== 'oracle'
  )
    throw new Error('Unexpected local profile');
  return db;
}

async function prepare(store) {
  let db = profile(store);
  if (process.argv[3] === '--profile-only') {
    console.log('Profile only', name, host, port, database);
    return;
  }
  const banner = sqlplus('select banner_full from v$version;');
  if (!banner.includes(version))
    throw new Error('Unexpected version ' + banner);
  console.log(banner);
  if (!db.users.length) {
    initialize(store, db);
    db = profile(store);
  }
  for (const username of accountNames) {
    const user = db.users.find((u) => u.username === username);
    if (!user?.hasSavedPassword)
      throw new Error('Missing local user ' + username);
    await verify(store, user);
    for (const proxy of user.proxies)
      if (proxy.proxySchema === 'SQLDB_REPORT') await verify(store, proxy);
  }
}

const store = createStore();
try {
  await prepare(store);
} finally {
  store.close();
}
