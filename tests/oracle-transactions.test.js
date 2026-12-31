import { test } from 'node:test';
import assert from 'node:assert/strict';
import oracledb from 'oracledb';
import { connectAdapter } from '../server/adapters.js';
import { connectWorksheets } from '../server/worksheet-sessions.js';
import { createApp } from '../server/app.js';
import { createActivityState } from '../server/query-activity.js';

async function oracle(
  context,
  { readOnly = true, autoCommit, count = 4001 } = {},
) {
  const calls = [],
    events = [],
    control = { active: false };
  const catalog = Array.from({ length: count }, (_, index) => ({
    schema: 'APP',
    name: `T_${index}`,
    type: 'TABLE',
  }));
  function result(rows) {
    const names = Object.keys(rows[0] ?? {});
    return {
      metaData: names.map((name) => ({ name })),
      resultSet: {
        async getRows() {
          return rows.map((row) => names.map((name) => row[name]));
        },
        async close() {
          calls.push({ kind: 'close' });
        },
      },
    };
  }
  const db = {
    get transactionInProgress() {
      return !!control.inProgress;
    },
    async getStatementInfo(sql) {
      calls.push({ kind: 'prepare', sql });
      const error = control.failPrepare?.(sql);
      if (error) throw error;
      return {
        statementType: control.statementType ?? oracledb.STMT_TYPE_SELECT,
      };
    },
    async execute(sql, binds = [], options) {
      calls.push({ kind: 'execute', sql, binds, options });
      if (sql === 'SET TRANSACTION READ ONLY') {
        if (control.failBegin) {
          control.failBegin = false;
          throw new Error('Begin failed');
        }
        assert.equal(
          control.active,
          false,
          'Do not start a second transaction inside a group',
        );
        control.active = true;
        return {};
      }
      assert.equal(
        control.active,
        readOnly,
        'All SELECTs must stay inside the operation transaction',
      );
      assert.equal(options.autoCommit, !readOnly && autoCommit !== false);
      const error = control.failSql?.(sql, binds);
      if (error) throw error;
      if (sql.includes('catalog_row')) {
        const [start, end] = binds.slice(-2);
        const rows = sql.includes('object_type=:')
          ? catalog.filter((row) => row.type === binds.at(-3))
          : catalog;
        return result(rows.slice(start, end));
      }
      if (sql.startsWith('UPDATE ')) return { rowsAffected: 3 };
      if (sql.includes('all_objects')) return result([{ found: 1 }]);
      if (sql.includes('dbms_metadata_transform_params'))
        return result(control.params?.[binds[0]] ?? []);
      if (sql.includes('all_tab_columns'))
        return result([
          {
            name: 'TITLE',
            type: 'VARCHAR2',
            char_length: 100,
            char_used: 'C',
            data_length: 400,
            nullable: 'Y',
            primarykey: 0,
            comment: 'Title',
          },
        ]);
      if (sql.includes('all_tab_comments'))
        return result([{ comment: 'Table comment' }]);
      if (sql.includes('ut_runner.get_suites_info'))
        return result([{ suite: 'TEST_CALC', test_name: 'ADDS' }]);
      if (sql.includes('AS lob_column'))
        return result([
          {
            index_name: 'SYS_C00042',
            table_owner: 'APP',
            table_name: 'SAMPLE',
            index_type: 'NORMAL',
            uniqueness: 'UNIQUE',
            visibility: 'VISIBLE',
            partitioned: 'NO',
            column_name: 'ID',
            descend: 'ASC',
          },
        ]);
      if (sql.includes('all_indexes'))
        return result([
          {
            schema: 'APP',
            name: 'IDX',
            kind: 'NORMAL',
            uniqueness: 'UNIQUE',
            primarykey: 0,
            status: 'VALID',
          },
        ]);
      if (sql.includes('all_ind_columns'))
        return result([
          {
            index_owner: 'APP',
            index_name: 'IDX',
            column_name: 'TITLE',
            descend: 'ASC',
          },
        ]);
      if (sql.includes('all_triggers'))
        return result([
          {
            schema: 'APP',
            name: 'TRG',
            status: 'ENABLED',
            timing: 'BEFORE STATEMENT',
            event: 'INSERT',
          },
        ]);
      if (sql.includes('DBMS_METADATA.OPEN'))
        return { outBinds: { ddl: 'CREATE TABLE sample(id NUMBER);' } };
      if (sql.includes('DBMS_METADATA'))
        return result([
          { definition: '\n  CREATE TABLE sample(title VARCHAR2(100 CHAR));' },
        ]);
      if (sql.includes('all_source'))
        return result([{ text: 'PROCEDURE sample AS BEGIN NULL; END;' }]);
      return result([{ value: 1 }]);
    },
    async rollback() {
      calls.push({ kind: 'rollback', sql: 'ROLLBACK' });
      assert.equal(control.active, true);
      control.active = false;
      if (control.failRollback) {
        control.failRollback = false;
        throw new Error('Rollback failed');
      }
    },
    async close() {},
  };
  context.mock.method(oracledb, 'getConnection', async () => db);
  const adapter = await connectAdapter(
    {
      type: 'oracle',
      host: 'test',
      port: 1521,
      database: 'service',
      username: 'APP',
      readOnly,
      autoCommit,
    },
    '',
    (event) => events.push(event),
  );
  context.after(() => adapter.close());
  return { adapter, calls, events, control, catalog };
}
const sqlCalls = (calls) =>
  calls.filter((call) => call.kind === 'execute' || call.kind === 'rollback');
const transactions = (calls) =>
  sqlCalls(calls)
    .filter((call) =>
      ['SET TRANSACTION READ ONLY', 'ROLLBACK'].includes(call.sql),
    )
    .map((call) => call.sql);
const pair = ['SET TRANSACTION READ ONLY', 'ROLLBACK'];
const table = { schema: 'APP', name: 'SAMPLE', type: 'TABLE' };

async function serveOracle(t, adapter) {
  const sessions = {
    get: () => ({ profile: { type: 'oracle' } }),
    call: (id, method, ...args) => adapter[method](...args),
  };
  const server = createApp({}, sessions, { serveStatic: false }).listen(
    0,
    '127.0.0.1',
  );
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('compare Oracle DDL in one read-only transaction per batch', async (t) => {
  const { adapter, calls, events } = await oracle(t);
  const base = await serveOracle(t, adapter);
  const response = await fetch(base + '/api/sessions/test/compare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      schema: 'APP',
      type: 'TABLE',
      names: ['T1', 'T2'],
      mode: 'definition',
      options: { includeStorage: false },
    }),
  });
  assert.equal(response.status, 200);
  const rows = await response.json();
  assert.equal(rows.length, 2);
  for (const row of rows) assert.match(row.definition, /CREATE TABLE/);
  assert.deepEqual(transactions(calls), pair);
  const ddl = sqlCalls(calls).filter((c) =>
    c.sql.includes('DBMS_METADATA.OPEN'),
  );
  assert.deepEqual(
    ddl.map((c) => c.binds.object_name),
    ['T1', 'T2'],
  );
  assert.ok(events.every((e) => e.source === 'internal'));
});

test('utPLSQL HTTP discovery and read-only execution guard', async (t) => {
  const { adapter, calls } = await oracle(t);
  const base = await serveOracle(t, adapter);
  function request(action) {
    return fetch(base + '/api/sessions/test/utplsql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, schema: 'APP', coverage: false }),
    });
  }
  const response = await request('list');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [
    { suite: 'TEST_CALC', test_name: 'ADDS' },
  ]);
  assert.deepEqual(transactions(calls), pair);
  const count = calls.length;
  assert.equal((await request('run')).status, 400);
  assert.equal(calls.length, count);
});

test('Oracle system indexes use one read-only catalog query', async (t) => {
  const { adapter, calls } = await oracle(t);
  const base = await serveOracle(t, adapter);
  const response = await fetch(base + '/api/sessions/test/compare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      schema: 'APP',
      type: 'INDEX',
      mode: 'systemIndexKeys',
    }),
  });
  assert.equal(response.status, 200);
  const [index] = await response.json();
  assert.equal(index.name, 'SYS_C00042');
  assert.equal(index.table, 'SAMPLE');
  assert.deepEqual(index.columns, [['ID', null, 'ASC']]);
  assert.deepEqual(transactions(calls), pair);
  const queries = sqlCalls(calls).filter((c) => c.sql.includes('all_indexes'));
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].binds, ['APP']);
});

test('Oracle view refresh filters ALL_OBJECTS before pagination', async (t) => {
  const { adapter, calls, events, catalog } = await oracle(t);
  catalog.at(-1).type = 'VIEW';
  const base = await serveOracle(t, adapter);
  const response = await fetch(
    base + '/api/sessions/test/objects?schema=APP&type=VIEW',
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [catalog.at(-1)]);
  const selects = sqlCalls(calls).filter((call) =>
    call.sql.includes('all_objects'),
  );
  assert.equal(selects.length, 1);
  assert.match(selects[0].sql, /WHERE owner=:1 AND object_type=:2/);
  assert.deepEqual(selects[0].binds, ['APP', 'VIEW', 0, 2000]);
  const activity = createActivityState();
  for (const event of events) activity.update(event);
  const { last } = activity.snapshot();
  assert.equal(last.sql, selects[0].sql);
  assert.deepEqual(last.binds, selects[0].binds);
  assert.equal(last.rowCount, 1);
  assert.ok(
    events
      .filter((e) => e.phase === 'transaction')
      .every((e) => e.rowCount == null),
  );
});

test('Oracle isolates worksheet transactions and autocommit', async (t) => {
  const calls = [];
  let connections = 0;
  t.mock.method(oracledb, 'getConnection', async (login) => {
    assert.equal(login.user, 'PROXY[APP]');
    const id = ++connections;
    return {
      async execute(sql, binds, { autoCommit }) {
        calls.push([id, sql, autoCommit]);
        this.transactionInProgress = !autoCommit && sql.startsWith('UPDATE');
        return { rowsAffected: 1 };
      },
      async close() {},
    };
  });
  const profile = {
    type: 'oracle',
    username: 'PROXY',
    proxySchema: 'APP',
    readOnly: false,
    autoCommit: true,
  };
  const db = await connectWorksheets(profile, '');
  const update = 'UPDATE sample SET value=1';
  const run = (id, sql, mode) => db.execute(sql, 1000, id, mode);
  assert.equal(connections, 1);
  assert.equal((await run(7, update, false)).transactionActive, true);
  assert.equal((await run(8, update)).transactionActive, false);
  await assert.rejects(run(7, update, true), /Autocommit/);
  await run(7, 'ROLLBACK', false);
  await run(7, update, false);
  await run(7, 'COMMIT', false);
  await run(7, update, true);
  assert.deepEqual(calls, [
    [2, update, false],
    [3, update, true],
    [2, 'ROLLBACK', false],
    [2, update, false],
    [2, 'COMMIT', false],
    [2, update, true],
  ]);
  assert.equal(profile.autoCommit, true);
  await db.releaseWorksheet(7);
  await db.releaseWorksheet(8);
  await db.close();
});

test('Oracle tools leave manual writes pending', async (t) => {
  const { adapter, calls, control } = await oracle(t, {
    readOnly: false,
    autoCommit: false,
    count: 1,
  });
  await adapter.execute('UPDATE sample SET value=1');
  control.inProgress = true;
  await adapter.objects();
  await adapter.execute('SELECT * FROM sample');
  await assert.rejects(adapter.exportRows('SELECT * FROM sample'), /COMMIT/);
  await assert.rejects(
    adapter.utplsql({
      action: 'run',
      schema: 'APP',
      coverage: false,
    }),
    /COMMIT/,
  );
  assert.deepEqual(transactions(calls), []);
  await adapter.execute('ROLLBACK;');
  await adapter.execute('COMMIT;');
  assert.deepEqual(
    sqlCalls(calls)
      .slice(-2)
      .map((c) => c.sql),
    ['ROLLBACK', 'COMMIT'],
  );
  assert.ok(sqlCalls(calls).every((c) => c.options.autoCommit === false));
});

test('Oracle activity includes affected rows for writes', async (t) => {
  const { adapter, events } = await oracle(t, { readOnly: false });
  await adapter.execute('UPDATE sample SET value=1');
  assert.equal(events.at(-1).rowCount, 3);
});

test('Oracle DDL settings pass through HTTP to DBMS_METADATA', async (t) => {
  const { adapter, calls } = await oracle(t);
  const base = await serveOracle(t, adapter);
  async function generate(transforms) {
    return fetch(base + '/api/sessions/test/details', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...table,
        view: 'definition',
        definitionOptions: {
          includeIndexes: false,
          includeComments: false,
          transforms,
        },
      }),
    });
  }
  for (const transforms of [{}, { PRETTY: false }, { STORAGE: false }]) {
    calls.length = 0;
    const response = await generate(transforms);
    const data = await response.json();
    assert.equal(response.status, 200, data.error);
    assert.match(data.definition, /CREATE TABLE/);
    const ddl = sqlCalls(calls).find((c) =>
      c.sql.includes('DBMS_METADATA.OPEN'),
    );
    assert.equal(ddl.binds.param0, Object.keys(transforms)[0]);
    if (ddl.binds.param0) assert.equal(ddl.binds.val0, 0);
  }
  calls.length = 0;
  assert.equal((await generate({ PRETTY: 'false' })).status, 400);
  assert.ok(!sqlCalls(calls).some((c) => c.sql.includes('DBMS_METADATA.OPEN')));
});

test('Oracle GET_DDL starts at the first SQL token', async (context) => {
  const { adapter } = await oracle(context);
  const result = await adapter.details(table, 'definition');
  assert.equal(
    result.definition,
    'CREATE TABLE sample(title VARCHAR2(100 CHAR));',
  );
});

test('configured DDL shares a read-only operation', async (context) => {
  const { adapter, calls, events } = await oracle(context);
  const result = await adapter.details(table, 'definition', {
    includeSchema: false,
    includeConstraints: false,
    includeStorage: false,
  });
  assert.match(result.definition, /CREATE TABLE/);
  assert.deepEqual(transactions(calls), pair);
  const ddl = sqlCalls(calls).find((call) =>
    call.sql.includes('DBMS_METADATA.OPEN'),
  );
  assert.equal(ddl.binds.param1, 'EMIT_SCHEMA');
  assert.equal(ddl.binds.val1, 0);
  assert.ok(events.every((event) => event.source === 'internal'));
});

test('Oracle loads typed DDL transforms once per type', async (context) => {
  const { adapter, calls, control } = await oracle(context);
  control.params = {
    TABLE: [
      { param: 'EXTRA', datatype: 'BOOLEAN', default_val: 'Y' },
      { param: 'PCTSPACE', datatype: 'NUMBER', default_val: '100' },
      { param: 'COLLATION_CLAUSE', datatype: 'TEXT', default_val: 'NEVER' },
      { param: 'DEFAULT', datatype: 'BOOLEAN', default_val: null },
    ],
    INDEX: [{ param: 'PCTSPACE', datatype: 'NUMBER', default_val: null }],
  };
  const result = await adapter.details(table, 'definition');
  const { fields, fallback } = result.oracleCatalog;
  assert.equal(fallback, false);
  assert.equal(fields.find((f) => f.name === 'EXTRA').value, true);
  assert.equal(fields.find((f) => f.name === 'PCTSPACE').value, 100);
  assert.ok(!fields.some((f) => ['DEFAULT', 'OID'].includes(f.name)));
  const options = {
    includeIndexes: true,
    includeComments: true,
    transforms: {
      EXTRA: false,
      PCTSPACE: 125,
      COLLATION_CLAUSE: 'ALWAYS',
      EMIT_SCHEMA: false,
      INHERIT: true,
    },
  };
  const { definition } = await adapter.details(table, 'definition', options);
  assert.match(definition, /COMMENT ON TABLE "SAMPLE" IS 'Table comment'$/);
  const queries = sqlCalls(calls);
  assert.deepEqual(
    queries
      .filter((c) => c.sql.includes('dbms_metadata_transform_params'))
      .map((c) => c.binds[0]),
    ['TABLE', 'INDEX'],
  );
  const [main, index] = queries.filter((c) =>
    c.sql.includes('DBMS_METADATA.OPEN'),
  );
  assert.equal(main.binds.param0, 'INHERIT');
  assert.equal(main.binds.val1, 'ALWAYS');
  assert.equal(main.binds.val3, 0);
  assert.equal(main.binds.val4, 125);
  assert.doesNotMatch(main.sql, /ALWAYS|EXTRA/);
  assert.equal(index.binds.object_type, 'INDEX');
  assert.equal(index.binds.param2, 'PCTSPACE');
  assert.equal(index.binds.param3, undefined);
  calls.length = 0;
  for (const transforms of [
    { EXTRA: 'TRUE' },
    { PCTSPACE: '100' },
    { COLLATION_CLAUSE: 'OTHER' },
    { UNKNOWN: true },
    { OID: true },
  ])
    await assert.rejects(adapter.details(table, 'definition', { transforms }));
  assert.ok(!sqlCalls(calls).some((c) => c.sql.includes('DBMS_METADATA.OPEN')));
});

test('other Oracle schemas keep grouped transactions', async (context) => {
  const { adapter, calls, control, events } = await oracle(context);
  await adapter.schemas();
  assert.deepEqual(transactions(calls), pair);
  const lookup = sqlCalls(calls).find((call) =>
    call.sql.includes('SELECT DISTINCT owner'),
  );
  assert.ok(lookup.sql.includes('CURRENT_SCHEMA'));
  assert.ok(lookup.sql.includes('all_objects'));
  calls.length = 0;
  await adapter.objects('REPORTS');
  assert.deepEqual(transactions(calls), pair);
  const pages = sqlCalls(calls).filter((call) =>
    call.sql.includes('catalog_row'),
  );
  assert.equal(pages.length, 3);
  assert.deepEqual(
    pages.map((call) => call.binds),
    [
      ['REPORTS', 0, 2000],
      ['REPORTS', 2000, 4000],
      ['REPORTS', 4000, 6000],
    ],
  );
  assert.equal(control.active, false);
  assert.ok(events.some((event) => event.source === 'internal'));
});

test(
  'all Oracle catalog pages share one read-only ' +
    'transaction and keep individual SQL ' +
    'activity',
  async (context) => {
    const { adapter, calls, events } = await oracle(context);
    const catalog = await adapter.objects();
    assert.equal(catalog.length, 4001);
    assert.deepEqual(transactions(calls), pair);
    const selects = sqlCalls(calls).filter((call) =>
      call.sql.includes('catalog_row'),
    );
    assert.deepEqual(
      selects.map((call) => call.binds),
      [
        [0, 2000],
        [2000, 4000],
        [4000, 6000],
      ],
    );
    assert.equal(sqlCalls(calls)[0].sql, pair[0]);
    assert.equal(sqlCalls(calls).at(-1).sql, 'ROLLBACK');
    const finished = events.filter((event) => event.state === 'success');
    assert.equal(
      finished.filter((event) => event.phase === 'execute').length,
      3,
    );
    assert.ok(finished.every((event) => event.source === 'internal'));
    assert.equal(
      finished.filter((event) => event.phase === 'transaction').length,
      2,
    );
    assert.equal(calls.filter((call) => call.kind === 'close').length, 3);
    assert.ok(!events.some((event) => event.phase === 'prepare'));
    const activity = createActivityState();
    for (const event of events) activity.update(event);
    const group = activity
      .groups()
      .entries.find((entry) => entry.sql.includes('catalog_row'));
    assert.equal(group.runCount, 3);
    assert.equal(group.rowCount, 1);
    assert.deepEqual(
      activity.runs(group.id).entries.map((entry) => entry.rowCount),
      [1, 2000, 2000],
    );
    assert.deepEqual(
      activity.runs(group.id).entries.map((entry) => entry.binds),
      [
        [4000, 6000],
        [2000, 4000],
        [0, 2000],
      ],
    );
    await adapter.execute('SELECT 1 FROM dual;');
    assert.deepEqual(transactions(calls), [...pair, ...pair]);
    assert.equal(
      events.filter(
        (event) =>
          event.state === 'success' &&
          event.source === 'user' &&
          event.phase === 'execute',
      ).length,
      1,
    );
  },
);

test(
  'catalog ending on an exact page boundary ' +
    'includes the empty final SELECT in the same ' +
    'transaction',
  async (context) => {
    const { adapter, calls } = await oracle(context, { count: 4000 });
    assert.equal((await adapter.objects()).length, 4000);
    assert.equal(
      sqlCalls(calls).filter((call) => call.sql.includes('catalog_row')).length,
      3,
    );
    assert.deepEqual(transactions(calls), pair);
  },
);

test(
  'a failed catalog page rolls back once, stops ' +
    'paging, and the next request starts a new ' +
    'transaction',
  async (context) => {
    const { adapter, calls, control } = await oracle(context),
      failure = new Error('Second page failed');
    control.failSql = (sql, binds) =>
      sql.includes('catalog_row') && binds[0] === 2000 ? failure : null;
    await assert.rejects(adapter.objects(), (error) => error === failure);
    assert.deepEqual(transactions(calls), pair);
    assert.equal(control.active, false);
    assert.equal(
      sqlCalls(calls).filter((call) => call.sql.includes('catalog_row')).length,
      2,
    );
    control.failSql = null;
    calls.length = 0;
    assert.equal((await adapter.objects()).length, 4001);
    assert.deepEqual(transactions(calls), pair);
  },
);

test(
  'statement preparation failure inside a metadata ' +
    'group still ends the ' +
    'transaction',
  async (context) => {
    const { adapter, calls, control } = await oracle(context),
      failure = new Error('Prepare failed');
    let prepares = 0;
    control.failPrepare = () => (++prepares === 2 ? failure : null);
    await assert.rejects(adapter.objects(), (error) => error === failure);
    assert.deepEqual(transactions(calls), pair);
    assert.equal(control.active, false);
    assert.equal(
      sqlCalls(calls).filter((call) => call.sql.includes('catalog_row')).length,
      1,
    );
  },
);

test(
  'each Oracle detail tab groups existence checks ' +
    'and metadata queries but closes before another ' +
    'tab',
  async (context) => {
    const { adapter, calls } = await oracle(context);
    for (const [view, queryCount] of [
      ['structure', 3],
      ['indexes', 3],
      ['triggers', 2],
      ['definition', 3],
    ]) {
      calls.length = 0;
      const data = await adapter.details(table, view);
      assert.ok(data);
      assert.deepEqual(transactions(calls), pair);
      assert.equal(sqlCalls(calls).length, queryCount + 2);
    }
  },
);

test(
  'Oracle definition fallback runs in the original ' +
    'transaction after a failed DDL ' +
    'lookup',
  async (context) => {
    const { adapter, calls, control } = await oracle(context);
    control.failSql = (sql) =>
      sql.includes('DBMS_METADATA') ? new Error('DDL unavailable') : null;
    const data = await adapter.details(
      { ...table, type: 'PROCEDURE' },
      'definition',
    );
    assert.match(data.definition, /PROCEDURE sample/);
    assert.deepEqual(transactions(calls), pair);
    assert.ok(sqlCalls(calls).some((call) => call.sql.includes('all_source')));
  },
);

test(
  'begin and rollback failures cannot leave the adapter using a ' +
    'previous operation scope',
  async (context) => {
    const { adapter, calls, control } = await oracle(context, { count: 1 });
    control.failBegin = true;
    await assert.rejects(adapter.objects(), /Begin failed/);
    assert.deepEqual(transactions(calls), [pair[0]]);
    calls.length = 0;
    control.failRollback = true;
    await assert.rejects(adapter.objects(), /Rollback failed/);
    assert.deepEqual(transactions(calls), pair);
    calls.length = 0;
    assert.equal((await adapter.objects()).length, 1);
    assert.deepEqual(transactions(calls), pair);
  },
);

test(
  'user statements retain their read-only check ' +
    'and each successful query has its own ' +
    'transaction',
  async (context) => {
    const { adapter, calls, control, events } = await oracle(context);
    control.statementType = -1;
    await assert.rejects(
      adapter.execute('DELETE FROM sample'),
      /pouze pro čtení/,
    );
    assert.deepEqual(sqlCalls(calls), []);
    const attempts = events.filter(
      (entry) => entry.sql === 'DELETE FROM sample',
    );
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0].id, attempts[1].id);
    assert.equal(attempts[1].state, 'error');
    assert.ok(attempts.every((entry) => entry.phase === 'execute'));
    control.statementType = oracledb.STMT_TYPE_SELECT;
    await adapter.execute('SELECT 1 FROM dual');
    await adapter.execute('SELECT 2 FROM dual');
    assert.deepEqual(transactions(calls), [...pair, ...pair]);
  },
);

test(
  'writable Oracle metadata operations do not ' +
    'start read-only ' +
    'transactions',
  async (context) => {
    const { adapter, calls } = await oracle(context, {
      readOnly: false,
      count: 2001,
    });
    assert.equal((await adapter.objects()).length, 2001);
    assert.deepEqual(transactions(calls), []);
    assert.ok(!calls.some((call) => call.kind === 'prepare'));
  },
);
