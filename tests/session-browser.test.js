import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browseSessions, monitorQuery } from '../server/session-browser.js';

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
