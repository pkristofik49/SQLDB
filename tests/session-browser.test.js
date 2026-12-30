import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browseSessions, monitorQuery } from '../server/session-browser.js';
import {
  connectedSessionFilter,
  isOracleInternal,
} from '../src/session-filters.js';

test('Oracle workers can run under real logins in USER sessions', () => {
  const session = { type: 'USER', username: 'SYS', status: 'ACTIVE' };
  for (const program of [
    'oracle@jumbo (P00K)',
    'oracle@jumbo (P000)',
    'oracle@db-01.example (P00Q)',
    'oracle@jumbo (J00A)',
    'oracle@jumbo (J00J)',
    'oracle@jumbo (J005)',
    ' ORACLE.EXE (J001) ',
    'oracle@jumbo (W000)',
  ]) {
    assert.ok(isOracleInternal({ ...session, program }), program);
  }
  for (const program of [
    'node.exe',
    'sqlplus@jumbo (TNS V1-V3)',
    'oracle@jumbo (TNS V1-V3)',
    'oracle@jumbo (LOCAL=NO)',
    'reporting (J00A)',
    'P00K',
    null,
  ]) {
    assert.ok(!isOracleInternal({ ...session, program }), program);
  }
  assert.ok(isOracleInternal({ ...session, type: 'BACKGROUND' }));
  assert.ok(isOracleInternal({ ...session, username: null }));
});

test('connected schemas use live proxy targets in this database', () => {
  const profile = { type: 'oracle', databaseId: 'db1', username: 'admin' };
  const states = [
    { profile, sessionId: null },
    { profile: { ...profile, proxySchema: 'sales' }, sessionId: 'proxy' },
    { profile: { ...profile, username: 'hr' }, sessionId: 'direct' },
    {
      profile: { ...profile, databaseId: 'db2', username: 'other' },
      sessionId: 'external',
    },
  ];
  const users = connectedSessionFilter(profile, states, {
    connectedUsers: true,
  });
  const schemas = connectedSessionFilter(profile, states, {
    connectedSchemas: true,
  });
  const both = connectedSessionFilter(profile, states, {
    connectedUsers: true,
    connectedSchemas: true,
  });
  const external = { username: 'APP', schemaname: 'SALES' };
  const switched = { username: 'HR', schemaname: 'OTHER' };
  assert.ok(schemas(external));
  assert.ok(!users(external));
  assert.ok(!both(external));
  assert.ok(users(switched));
  assert.ok(!schemas(switched));
  assert.ok(!both(switched));
  assert.ok(both({ username: 'SALES', schemaname: 'HR' }));
  assert.ok(!users({ username: 'ADMIN' }));
  assert.ok(!users({ username: 'OTHER' }));
  assert.ok(!schemas({ username: 'HR', schemaname: null }));
  assert.equal(connectedSessionFilter(profile, states, {}), null);
});

test('connected PostgreSQL roles match the database and exact login', () => {
  const profile = { id: 'a', type: 'postgres', database: 'db', username: 'HR' };
  const states = [
    { profile, sessionId: 'one' },
    { profile: { ...profile, id: 'b', username: 'hr' }, sessionId: 'two' },
  ];
  const matches = connectedSessionFilter(profile, states, {
    connectedUsers: true,
  });
  assert.ok(matches({ username: 'HR', datname: 'db' }));
  assert.ok(!matches({ username: 'HR', datname: 'elsewhere' }));
  assert.ok(!matches({ username: 'hr', datname: 'db' }));
  for (const view of ['sessions', 'locks', 'waits']) {
    const { sql } = monitorQuery('postgres', { view });
    assert.match(sql, /s\.datname\b/);
  }
});

test('Oracle monitor queries bind SID and serial for every detail', () => {
  const session = { sid: 154, serial_no: 33289 };
  for (const view of [
    'sessions',
    'process',
    'io',
    'waits',
    'statement',
    'previous',
    'cursors',
    'access',
    'locks',
    'undo',
    'longops',
    'statistics',
  ]) {
    const { sql, binds } = monitorQuery('oracle', { view, session });
    assert.match(sql, /^SELECT /);
    assert.match(sql, /WHERE s.sid = :1 AND s.serial# = :2/);
    assert.deepEqual(binds, [154, 33289]);
    if (view === 'statement') assert.match(sql, /q.sql_fulltext/);
  }
  for (const view of ['sessions', 'locks', 'undo', 'waits']) {
    const { sql, binds } = monitorQuery('oracle', { view });
    assert.match(sql, /s.serial# AS serial_no/);
    assert.match(sql, /s\.type\b/);
    assert.match(sql, /s\.program\b/);
    assert.match(sql, /s\.schemaname\b/);
    assert.doesNotMatch(sql, /sql_fulltext/);
    assert.deepEqual(binds, []);
  }
});

test('Postgres sessions are matched on backend start time and PID', () => {
  const session = { sid: 523, serial_no: '1798631423.123456' };
  for (const view of ['sessions', 'process', 'waits', 'statement', 'locks']) {
    const { sql, binds } = monitorQuery('postgres', { view, session });
    assert.match(sql, /s.pid = \$1 AND EXTRACT.*s.backend_start.*= \$2/);
    assert.deepEqual(binds, [523, session.serial_no]);
  }
});

test('only known monitor views and bounded identifiers are accepted', () => {
  for (const request of [
    { view: 'statement' },
    { view: '__proto__' },
    { view: 'sessions;' },
    { view: 'locks', session: null },
    { view: 'locks', session: { sid: 'x', serial_no: 17 } },
    { view: 'statement', session: { sid: 12, serial_no: '5 OR 1=1' } },
  ]) {
    for (const engine of ['oracle', 'postgres'])
      assert.throws(() => monitorQuery(engine, request));
  }
});

test('large session snapshots explicitly report truncation', async () => {
  const result = await browseSessions(
    { type: 'oracle' },
    { view: 'sessions' },
    async (sql, binds, limit) =>
      Array.from({ length: limit }, (_, sid) => ({ sid })),
  );
  assert.equal(result.truncated, true);
  assert.equal(result.rows.length, 5000);
});
