import { test } from 'node:test';
import assert from 'node:assert/strict';
import oracledb from 'oracledb';
import { unitTests, testTimeout } from '../server/oracle/utplsql.js';
import { createQueryObserver } from '../server/query-activity.js';

const oracle = { type: 'oracle', readOnly: false };
const run = { action: 'run', schema: 'APP', coverage: true };

function mockRun(options = {}) {
  const calls = [];
  const events = [];
  const closed = [];
  const activity = createQueryObserver((event) => events.push(event));
  function cursor(name) {
    return {
      async getRows() {
        if (options.fail === name) throw new Error('Fetch failed');
        return [
          [null, 'initialize'],
          ['<' + name + '>'],
          [
            {
              getData: async () => '</' + name + '>',
              destroy: () => closed.push(name + '-clob'),
            },
          ],
        ];
      },
      async close() {
        closed.push(name);
      },
    };
  }
  const db = {
    callTimeout: 25000,
    async execute(sql, binds, settings) {
      calls.push({ sql, binds, settings });
      assert.equal(db.callTimeout, testTimeout);
      if (options.fail === 'execute') throw new Error('ORA-01031');
      const outBinds = { junit: cursor('testsuites') };
      if (binds.coverage) outBinds.coverage = cursor('coverage');
      return { outBinds };
    },
    async rollback() {
      closed.push('rollback');
    },
  };
  return {
    db,
    calls,
    events,
    closed,
    execute: (opts) =>
      unitTests(oracle, { ...run, ...opts }, null, db, activity),
  };
}

test('utPLSQL runs both reporters once and restores the session', async () => {
  const { db, calls, events, closed, execute } = mockRun();
  const result = await execute({ suite: 'T_SUM', test: 'ADDS' });
  assert.equal(calls.length, 1);
  const [{ sql, binds, settings }] = calls;
  assert.match(sql, /ut_reporters\(j, c\)/);
  assert.match(sql, /a_coverage_schemes => ut_varchar2_list\(:owner\)/);
  assert.equal(binds.test_path, 'APP.T_SUM.ADDS');
  assert.equal(binds.owner, 'APP');
  assert.equal(binds.junit.type, oracledb.CURSOR);
  assert.equal(binds.coverage.dir, oracledb.BIND_OUT);
  assert.equal(settings.autoCommit, false);
  assert.equal(db.callTimeout, 25000);
  assert.deepEqual(result, {
    junit: '<testsuites>\n</testsuites>',
    coverage: '<coverage>\n</coverage>',
  });
  assert.deepEqual(closed, [
    'testsuites-clob',
    'coverage-clob',
    'testsuites',
    'coverage',
    'rollback',
  ]);
  assert.equal(events[0].binds.test_path, 'APP.T_SUM.ADDS');
  assert.equal(events[1].state, 'success');
});

test('default run does not require the coverage reporter', async () => {
  const { calls, execute } = mockRun();
  assert.equal((await execute({ coverage: false })).coverage, null);
  assert.doesNotMatch(calls[0].sql, /coverage/i);
  assert.equal(calls[0].binds.test_path, 'APP');
  await execute({ suite: 'TEST_JOB', coverage: false });
  assert.equal(calls[1].binds.test_path, 'APP.TEST_JOB');
  await execute({ coverageSchema: 'CODE' });
  assert.equal(calls[2].binds.owner, 'CODE');
  assert.equal(calls[2].binds.test_path, 'APP');
});

test('utPLSQL errors close report cursors and restore timeout', async () => {
  for (const fail of ['execute', 'testsuites', 'coverage']) {
    const { execute, closed, db, events } = mockRun({ fail });
    await assert.rejects(execute(), /Fetch failed|ORA-01031/);
    assert.equal(events[1].state, 'error');
    assert.equal(closed.at(-1), 'rollback');
    assert.equal(db.callTimeout, 25000);
    if (fail !== 'execute') {
      assert.ok(closed.includes('testsuites'));
      assert.ok(closed.includes('coverage'));
    }
  }
});

test('utPLSQL blocks read-only runs and invalid test paths', async () => {
  for (const profile of [{ ...oracle, readOnly: true }, { type: 'postgres' }])
    await assert.rejects(unitTests(profile, run), /utPLSQL|čtení/);
  const { execute, calls } = mockRun();
  for (const request of [
    { schema: '*' },
    { suite: 'A,B' },
    { test: 'X' },
    { suite: 'T', test: 'A.B' },
    { schema: 'APP:OTHER' },
    { coverage: 'false' },
    { action: 'unknown' },
  ])
    await assert.rejects(execute(request), /utPLSQL/);
  assert.equal(calls.length, 0);
});

test('suite discovery and source inspection use bound names', async () => {
  const calls = [];
  const records = async (...args) => calls.push(args);
  await unitTests(oracle, { action: 'list', schema: 'QA' }, records);
  await unitTests(
    oracle,
    {
      action: 'source',
      schema: 'QA',
      name: 'CALC',
      type: 'PACKAGE BODY',
    },
    records,
  );
  assert.match(calls[0][0], /ut_runner.get_suites_info/);
  assert.deepEqual(calls[0][1], ['QA']);
  assert.match(calls[1][0], /all_source/);
  assert.deepEqual(calls[1][1], ['QA', 'CALC', 'PACKAGE BODY']);
  assert.equal(calls[1][2], Infinity);
});
