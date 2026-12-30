import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browseSessions, monitorQuery } from '../server/session-browser.js';
import {
  connectedSessionFilter,
  isOracleInternal,
} from '../src/session-filters.js';

test('Oracle internal filtering ignores the program and schema', () => {
  const session = { type: 'USER', username: 'GCEN_OWN', schemaname: 'SYS' };
  for (const program of [
    'oracle@jumbo (P00K)',
    'oracle@jumbo (J00A)',
    'ORACLE.EXE (J001)',
    'node.exe',
    null,
  ]) {
    assert.ok(!isOracleInternal({ ...session, program }));
    for (const username of ['SYS', ' system ', 'DBSNMP', 'XDB', 'MDSYS'])
      assert.ok(isOracleInternal({ ...session, username, program }));
  }
  assert.ok(!isOracleInternal({ ...session, username: 'SYS_REPORTS' }));
  assert.ok(isOracleInternal({ ...session, type: 'BACKGROUND' }));
  assert.ok(isOracleInternal({ ...session, username: null }));
});

test('Oracle dictionary flags take precedence over fallback names', () => {
  const session = { type: 'USER', username: 'APEX_240200' };
  assert.ok(isOracleInternal({ ...session, oracle_maintained: 'Y' }));
  assert.ok(!isOracleInternal({ ...session, oracle_maintained: 'N' }));
  const legacy = { ...session, username: 'SYSMAN' };
  assert.ok(isOracleInternal({ ...legacy, oracle_maintained: null }));
  assert.ok(!isOracleInternal({ ...legacy, oracle_maintained: 'N' }));
});

test('only supported Oracle overviews join account metadata', async () => {
  for (const view of ['sessions', 'locks', 'undo', 'waits']) {
    const records = async (sql) => {
      assert.match(sql, /u\.oracle_maintained/);
      assert.match(
        sql,
        /LEFT JOIN sys\.all_users u ON u.username = s.username/,
      );
      return [];
    };
    await browseSessions({ type: 'oracle' }, { view }, records, 1_201_000_200);
    const legacy = monitorQuery('oracle', { view }, 1_201_000_100);
    assert.doesNotMatch(legacy.sql, /oracle_maintained|all_users/);
  }
  const session = { sid: 1, serial_no: 2 };
  const detail = { view: 'sessions', session };
  const modern = 1_900_000_000;
  assert.doesNotMatch(monitorQuery('oracle', detail, modern).sql, /all_users/);
  const pg = monitorQuery('postgres', { view: 'sessions' }, modern);
  assert.doesNotMatch(pg.sql, /oracle_maintained|all_users/);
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
    connectedOnly: true,
    connectedBy: 'users',
  });
  const schemas = connectedSessionFilter(profile, states, {
    connectedOnly: true,
    connectedBy: 'schemas',
  });
  const external = { username: 'APP', schemaname: 'SALES' };
  const switched = { username: 'HR', schemaname: 'OTHER' };
  assert.ok(schemas(external));
  assert.ok(!users(external));
  assert.ok(users(switched));
  assert.ok(!schemas(switched));
  assert.ok(users({ username: 'SALES', schemaname: 'HR' }));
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
    connectedOnly: true,
    connectedBy: 'users',
  });
  assert.ok(matches({ username: 'HR', datname: 'db' }));
  assert.ok(!matches({ username: 'HR', datname: 'elsewhere' }));
  assert.ok(!matches({ username: 'hr', datname: 'db' }));
  for (const view of ['sessions', 'locks', 'waits']) {
    const { sql } = monitorQuery('postgres', { view });
    assert.match(sql, /s\.datname\b/);
  }
});

test('SQL ID stats use binds and separate cache totals from AWR', async () => {
  const sqlId = 'abc0123456789';
  const queries = [];
  const records = async (sql, binds) => {
    assert.deepEqual(binds, [sqlId]);
    queries.push(sql);
    return [];
  };
  for (const view of ['sqlStats', 'sqlHistory']) {
    const request = { view, sqlId };
    await browseSessions({ type: 'oracle' }, request, records, 1900000000);
    await assert.rejects(
      browseSessions({ type: 'postgres' }, request, records),
    );
    for (const invalid of [null, 1, 'short', "abc'123456789", [sqlId]]) {
      await assert.rejects(
        browseSessions({ type: 'oracle' }, { view, sqlId: invalid }, records),
      );
    }
  }
  assert.equal(queries.length, 2);
  assert.match(queries[0], /v\$sqlarea\s+WHERE sql_id = :1/);
  assert.doesNotMatch(queries[0], /dba_hist/i);
  assert.match(queries[1], /SUM\(h.elapsed_time_delta\)/);
  assert.match(queries[1], /SUM\(h.executions_delta\)/);
  assert.match(queries[1], /INTERVAL '1' DAY/);
  assert.match(queries[1], /s.instance_number = h.instance_number/);
  assert.match(queries[1], /s.dbid = h.dbid/);
  assert.match(queries[1], /h.con_id =/);
});

test('Oracle monitor queries bind SID and serial for every detail', () => {
  const session = { sid: 154, serial_no: 33289 };
  for (const view of [
    'sessions',
    'process',
    'io',
    'waits',
    'statement',
    'plan',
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
    if (view === 'plan') {
      assert.match(sql, /JOIN v\$sql_plan p ON p.sql_id = s.sql_id/);
      assert.match(sql, /p.child_number = s.sql_child_number/);
      assert.match(sql, /p.address = s.sql_address/);
      assert.match(sql, /p.hash_value = s.sql_hash_value/);
      assert.match(sql, /ORDER BY p.id$/);
      assert.doesNotMatch(sql, /EXPLAIN PLAN|sql_fulltext/i);
    }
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
    { view: 'plan' },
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
