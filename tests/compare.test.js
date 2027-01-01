import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  comparisonSettings,
  comparisonSchema,
  comparisonPreferences,
  comparisonOptions,
  comparisonKeys,
  compareText,
  matchObjects,
  displayText,
  alignLines,
} from '../client/comparison.js';
import { comparisonBatch } from '../server/comparison.js';
import { generateDefinition } from '../server/definition-generator.js';
import { sequencePreview } from '../client/oracle/sequence-comparison.js';
import { formatForComparison } from '../client/format-statement.js';

const settings = {
  ...comparisonSettings('dev'),
  engine: 'oracle',
  source: { schema: 'DEV' },
  target: { schema: 'PROD' },
};
test('default schema follows the Oracle login, including proxies', () => {
  const schema = (username, proxySchema) =>
    comparisonSchema({
      profile: { type: 'oracle', username, proxySchema },
      objects: [{ schema: 'OTHER' }],
    });
  assert.equal(schema('gcen_own'), 'GCEN_OWN');
  assert.equal(schema('xxx', 'itfs4_own'), 'ITFS4_OWN');
  assert.equal(schema('xxx[itfs4_own]'), 'ITFS4_OWN');
});

test('comparison preferences only include reusable settings', () => {
  const ui = comparisonSettings('session-id', {
    name: 'MY_PACKAGE',
    schema: 'DEV',
    type: 'PACKAGE',
  });
  ui.report = { rows: [{ text: 'private SQL' }] };
  ui.search = 'private search';
  ui.loading = true;
  ui.pattern = 'APP_*';
  ui.exclude = 'TMP_*';
  ui.types = [];
  ui.oracleCode.ignoreQuotes = false;
  const saved = comparisonPreferences('oracle', ui);
  assert.deepEqual(saved.types, []);
  assert.equal(saved.pattern, 'APP_*');
  assert.equal(saved.exclude, 'TMP_*');
  for (const key of [
    'source',
    'target',
    'single',
    'type',
    'report',
    'search',
    'filter',
    'loading',
  ])
    assert.ok(!(key in saved));
  ui.oracleCode.ignoreQuotes = true;
  assert.equal(saved.oracleCode.ignoreQuotes, false);
  assert.deepEqual(comparisonPreferences('oracle', saved), saved);
});

test('invalid saved comparison settings fall back to valid defaults', () => {
  const saved = {
    mode: 'invalid',
    types: ['PACKAGE', 'VIEW', 'VIEW'],
    ignoreStorage: 'false',
    includeComments: true,
    pattern: 123,
    oracleCode: { caseSensitive: true, extra: true, ignoreSpace: null },
  };
  const prefs = comparisonPreferences('sqlite', saved);
  assert.deepEqual(prefs.types, ['VIEW']);
  assert.equal(prefs.mode, 'definition');
  assert.equal(prefs.pattern, '');
  assert.equal(prefs.ignoreStorage, true);
  assert.equal(prefs.includeComments, true);
  assert.deepEqual(prefs.oracleCode, {
    ...settings.oracleCode,
    caseSensitive: true,
  });
});

test('SQL comparison respects literals and token boundaries', () => {
  const same = (l, r, opts = {}) => compareText(l, r, { ...settings, ...opts });
  assert.ok(same('SELECT "PROD"."A" FROM PROD.T', 'SELECT "A"\nFROM DEV.T'));
  assert.ok(
    !same('SELECT "PROD"."A"', 'SELECT "DEV"."A"', { ignoreSchema: false }),
  );
  assert.ok(!same("SELECT 'PROD.CODE'", "SELECT 'DEV.CODE'"));
  assert.ok(!same("SELECT 'ab  cd'", "SELECT 'ab cd'"));
  assert.ok(!same('SELECT A B', 'SELECT AB'));
  assert.ok(!same('SELECT x', 'SELECT  x', { ignoreSpace: false }));
  assert.ok(
    same('SELECT -- info\n a', 'select /* info */ A', {
      ignoreCase: true,
      ignoreComments: true,
    }),
  );
  assert.ok(
    !same("SELECT q'[-- test]'", "SELECT q'[-- TEST]'", {
      ignoreCase: true,
      ignoreComments: true,
    }),
  );
  assert.ok(!same('SELECT "ID"', 'SELECT "id"', { ignoreCase: true }));
  assert.ok(
    !same('SELECT $$hello world$$', 'SELECT $$hello  world$$', {
      engine: 'postgres',
    }),
  );
});

test('ignore only trailing NO INMEMORY on Oracle tables', () => {
  const options = comparisonOptions(settings, 'oracle');
  const base = [
    'CREATE TABLE "ITFS4H_OWN"."ISA_INVOICE_CREDITOR"',
    '  ("HEADER_ID" NUMBER NOT NULL ENABLE,',
    '   "CREDITOR_ID" NUMBER NOT NULL ENABLE,',
    '   PRIMARY KEY ("HEADER_ID", "CREDITOR_ID")',
    '   USING INDEX ENABLE',
    '  )',
  ].join('\n');
  const target = base + '  NO INMEMORY ;';
  const source = base + ' ;';
  assert.ok(compareText(target, source, options));
  assert.deepEqual(
    comparisonKeys(target, 'oracle', 'DEV', options),
    comparisonKeys(source, 'oracle', 'DEV', options),
  );
  assert.ok(compareText(base, base + ' no\n inmemory', options));
  const strict = { ...options, ignoreNoInmemory: false };
  assert.ok(!compareText(target, source, strict));
  assert.ok(!compareText(target, source, options, 'VIEW'));
  assert.ok(!compareText(target, source, { ...options, engine: 'postgres' }));
  assert.ok(!compareText(target, source, { ...options, mode: 'structure' }));
  assert.ok(!compareText(base + ' INMEMORY;', source, options));
  assert.ok(!compareText(target, source.replace('NUMBER', 'DATE'), options));
  assert.ok(!compareText(base + ' NO INMEMORY (id);', source, options));
  const comments = "\nCOMMENT ON TABLE t IS 'NO INMEMORY';";
  assert.ok(compareText(target + comments, source + comments, options));
  assert.ok(
    !compareText(
      source + comments,
      source + comments.replace('NO ', ''),
      options,
    ),
  );
  const data = "CREATE TABLE t (col VARCHAR2(20) DEFAULT 'NO INMEMORY');";
  assert.ok(!compareText(data, data.replace('NO ', ''), options));
  assert.ok(!compareText(base + ' /* NO INMEMORY */;', source, options));
});

test('Oracle CHECK and primary key order in ISA_SMR_HEADER', () => {
  const options = comparisonOptions(settings, 'oracle');
  const header = [
    'CREATE TABLE "ITFS4H_OWN"."ISA_SMR_HEADER" (',
    '  "HEADER_ID" NUMBER(16,0),',
    '  "REFERENCE_ID" NUMBER,',
    '  "INVOICE_RECEIPT_DATE" DATE,',
  ].join('\n');
  const check = '  CHECK ("REFERENCE_ID" IS NOT NULL) ENABLE';
  const pk = '  PRIMARY KEY ("HEADER_ID")\n  USING INDEX ENABLE';
  const comment = "COMMENT ON TABLE t IS 'CHECK (a,b), PRIMARY KEY';";
  const ddl = (constraints, tail) =>
    [header, constraints.join(',\n'), '  )' + tail + ' ;', comment].join('\n');
  const target = ddl([pk, check], '  NO INMEMORY');
  const source = ddl([check, pk], '');
  const clean = (definition) => displayText({ definition }, options);
  assert.ok(compareText(clean(target), clean(source), options));
  assert.deepEqual(
    comparisonKeys(clean(target), 'oracle', 'PROD', options),
    comparisonKeys(clean(source), 'oracle', 'DEV', options),
  );
  assert.ok(clean(target).endsWith(comment));
  for (const other of [
    source.replace('IS NOT NULL', 'IS NULL'),
    source.replace('ENABLE', 'DISABLE'),
    source.replace('USING INDEX', ''),
    ddl([pk], ''),
    ddl([pk, check, check], ''),
  ])
    assert.ok(!compareText(clean(target), clean(other), options));
  assert.equal(displayText({ definition: target }, options, 'VIEW'), target);
});

test('constraint sorting preserves column order, expressions and keys', () => {
  const options = comparisonOptions(settings, 'oracle');
  const clauses = [
    'CONSTRAINT "X,Y" UNIQUE (a,b)',
    'FOREIGN KEY (a,b) REFERENCES parent(x,y)',
    "CHECK (coalesce(a,b) IN (1,2) AND c <> q'[), CHECK (]')",
    "CHECK (c IN ('A,B', 'C'))",
    'PRIMARY KEY (b,a) USING INDEX ENABLE',
  ];
  const columns = 'a NUMBER, b NUMBER CHECK (b > 0), "CHECK" VARCHAR2(10)';
  const ddl = (list) =>
    'CREATE TABLE t (' + columns + ', ' + list.join(', ') + ');';
  const a = ddl(clauses);
  const b = ddl([...clauses].reverse());
  const clean = (definition) => displayText({ definition }, options);
  assert.equal(clean(a), clean(b));
  assert.ok(clean(a).includes(columns));
  for (const clause of clauses) assert.ok(clean(a).includes(clause));
  for (const changed of [
    b.replace('(b,a)', '(a,b)'),
    b.replace('a NUMBER, b NUMBER', 'b NUMBER, a NUMBER'),
    b.replace('(x,y)', '(y,x)'),
    b.replace("'A,B'", "'B,A'"),
    b.replace('b > 0', 'b > 1'),
  ])
    assert.ok(!compareText(clean(a), clean(changed), options));
  const incomplete = a.slice(0, -2);
  assert.equal(clean(incomplete), incomplete);
});

test('Oracle table storage is optional in comparison and diff', () => {
  const options = comparisonOptions(settings, 'oracle');
  const base = [
    'CREATE TABLE "ITFS4H_OWN"."ISA_BATCH" (',
    '  "BATCH_ID" NUMBER(16,0) NOT NULL ENABLE,',
    '  "DATA" CLOB, "RESPONSE_DATA" CLOB,',
    '  CONSTRAINT "ISA_BATCH_PK" PRIMARY KEY ("BATCH_ID")',
    '  USING INDEX ENABLE',
    ')',
  ].join('\n');
  const storage = [
    'LOB ("DATA") STORE AS SECUREFILE "SYS_LOB0008843880C00010$$"(',
    ' ENABLE STORAGE IN ROW CHUNK 8192 STORAGE (INITIAL 65536 NEXT 65536)',
    ' NOCACHE LOGGING NOCOMPRESS KEEP_DUPLICATES )',
    'LOB ("RESPONSE_DATA") STORE AS SECUREFILE "SYS_LOB0247015318C00014$$"',
    ' (ENABLE STORAGE IN ROW NOCACHE LOGGING NOCOMPRESS KEEP_DUPLICATES )',
  ].join('\n');
  const ddl = base + '\n' + storage + ' ;';
  const other = base + '  NO INMEMORY ;';
  const clean = (definition, opts = {}, type = 'TABLE') =>
    displayText({ definition }, { ...options, ...opts }, type);
  assert.equal(clean(ddl), base + ' ;');
  assert.ok(compareText(clean(ddl), clean(other), options));
  assert.equal(clean(ddl, { ignoreStorage: false }), ddl);
  assert.equal(clean(ddl, { engine: 'postgres' }), ddl);
  assert.equal(clean(ddl, { mode: 'names' }), ddl);
  assert.equal(clean(ddl, {}, 'VIEW'), ddl);
  assert.equal(
    clean(ddl.replace('CLOB', 'BLOB')),
    base.replace('CLOB', 'BLOB') + ' ;',
  );
  const key = ddl.replace('PRIMARY KEY', 'UNIQUE');
  assert.ok(!compareText(clean(key), clean(other), options));
  assert.ok(!compareText(clean(ddl), clean(base + ' INMEMORY ;'), options));
  const strict = { ...options, ignoreNoInmemory: false };
  assert.ok(!compareText(clean(ddl), clean(other), strict));
});

test('storage cleanup preserves literals, partitioning and later SQL', () => {
  const base = "CREATE TABLE t (x CLOB DEFAULT q'[LOB (x) STORE AS (y)]')";
  const tail = [
    ' PARTITION BY HASH (x) PARTITIONS 4;',
    "COMMENT ON TABLE t IS 'LOB (x) STORE AS SECUREFILE (y)';",
  ].join('\n');
  const clean = (definition) => displayText({ definition }, settings);
  for (const clause of [
    'storage (initial 1024) tablespace "DATA"',
    'lob (x) store as basicfile my_segment (tablespace data)',
    'LOB (x) STORE AS (CHUNK 4096)',
    'LOB (x) STORE AS SECUREFILE "name)" (STORAGE (INITIAL 2048))',
  ])
    assert.equal(clean(base + ' ' + clause + tail), base + tail);
  const incomplete = base + ' LOB (x) STORE AS SECUREFILE (NOCACHE;';
  assert.equal(clean(incomplete), incomplete);
  const comment = base + ' /* LOB (x) STORE AS (x) */;';
  assert.equal(clean(comment), comment);
});

test('Oracle package headers use the same rules in results and diff', () => {
  const options = comparisonOptions(settings, 'oracle');
  const a = 'PACKAGE "ISA_PK_COMMON"\nAS';
  const b = 'PACKAGE isa_pk_common\nAS';
  assert.ok(compareText(a, b, options));
  assert.deepEqual(
    comparisonKeys(a, 'oracle', 'PROD', options),
    comparisonKeys(b, 'oracle', 'DEV', options),
  );
  assert.ok(!compareText(a, b, { ...options, ignoreQuotes: false }));
  const strict = comparisonOptions(
    {
      ...settings,
      oracleCode: { ...settings.oracleCode, caseSensitive: true },
    },
    'oracle',
  );
  assert.ok(!compareText(a, b, strict));
  assert.ok(compareText(a, b.toUpperCase(), strict));
  assert.ok(compareText('PROCEDURE "P";', 'procedure p;', options));
  assert.ok(!compareText('PACKAGE "P.Q"', 'PACKAGE P.Q', options));
  assert.ok(!compareText("x := 'A';", "x := 'a';", options));
  assert.ok(!compareText(`x := '"ABC"';`, "x := 'ABC';", options));
  assert.ok(!compareText(a + ' -- old', b + ' -- new', options));
  const ignore = { ...options, ignoreComments: true };
  assert.ok(compareText(a + ' -- old', b + ' /* new */', ignore));
  assert.ok(!compareText("x:=q'[-- A]';", "x:=q'[-- a]';", ignore));
  assert.ok(
    !compareText(a, b.replace(' ', '  '), { ...options, ignoreSpace: false }),
  );
  assert.ok(!compareText(a, b, comparisonOptions(settings, 'postgres')));
  const structure = comparisonOptions(
    { ...settings, mode: 'structure' },
    'oracle',
  );
  assert.ok(!compareText('"ID" NUMBER', '"id" NUMBER', structure));
});

test('formatting before comparison preserves Oracle source tokens', () => {
  const a = 'PACKAGE p AS a NUMBER:=1; END p;';
  const b = 'PACKAGE p AS\n  a NUMBER := 1;\nEND p;';
  assert.equal(formatForComparison(a), formatForComparison(b));
  assert.match(formatForComparison(a), /\nEND p;/);
  const source = `PACKAGE BODY p AS
  app varchar2(42) := upper($$plsql_unit);
  msg varchar2(20) := q'[x "y"   --]';
  END p;`;
  const formatted = formatForComparison(source);
  assert.ok(formatted.includes('$$plsql_unit'));
  assert.ok(formatted.includes(`q'[x "y"   --]'`));
});

test('match by object name and kind, with include and exclude masks', () => {
  const table = (name) => ({ type: 'TABLE', name });
  const view = (name) => ({ type: 'VIEW', name });
  const source = [table('A.1'), table('A.2'), view('A.1'), view('XXX')];
  const target = [table('A.1'), table('A10'), view('B')];
  const rows = matchObjects(source, target, {
    ...settings,
    pattern: 'a.?, B',
    exclude: '*.2',
  });
  assert.equal(rows.length, 3);
  assert.equal(rows.filter((row) => row.source && row.target).length, 1);
  assert.equal(rows.find((row) => !row.target).type, 'VIEW');
  assert.equal(rows.find((row) => !row.source).target.name, 'B');
  const pair = matchObjects(source, target, {
    ...settings,
    single: true,
    type: 'TABLE',
    source: { name: 'A.2' },
    target: { name: 'A10' },
  });
  assert.equal(pair.length, 1);
  assert.equal(pair[0].target.name, 'A10');
  assert.equal(pair[0].source.name, 'A.2');
});

test('align insertions, replacements and distant edits in large files', () => {
  assert.deepEqual(alignLines(['a', 'b', 'c'], ['a', 'x', 'y', 'c']), [
    [0, 0, false],
    [1, 1, true],
    [null, 2, true],
    [2, 3, false],
  ]);
  assert.deepEqual(alignLines([], ['a']), [[null, 0, true]]);
  const a = Array.from({ length: 4000 }, (_, i) => 'line ' + i);
  const b = ['before', ...a, 'after'];
  b[150] = 'modified';
  const lines = alignLines(a, b);
  assert.equal(lines.filter(([, , changed]) => changed).length, 3);
  for (const [i, j, changed] of lines) if (!changed) assert.equal(a[i], b[j]);
});

test('read Oracle package bodies in order with binds', async () => {
  const spec = {
    mode: 'definition',
    schema: 'DEV',
    type: 'PACKAGE BODY',
    names: ['X', 'Y', 'Z'],
  };
  const rows = await comparisonBatch(
    'oracle',
    spec,
    async (sql, binds, limit) => {
      assert.match(sql, /FROM all_source/);
      assert.deepEqual(binds, ['DEV', 'PACKAGE BODY', 'X', 'Y', 'Z']);
      assert.equal(limit, Infinity);
      return [
        { name: 'Y', text: 'Y' },
        { name: 'X', text: 'BODY X\n' },
        { name: 'X', text: 'END;' },
      ];
    },
  );
  assert.equal(rows[0].definition, 'BODY X\nEND;');
  assert.equal(rows[1].definition, 'Y');
  assert.ok(rows[2].error);
  await assert.rejects(
    comparisonBatch('oracle', {
      ...spec,
      names: Array(21).fill('X'),
    }),
  );
});

test('report errors separately for each definition', async () => {
  const rows = await comparisonBatch(
    'oracle',
    {
      mode: 'definition',
      schema: 'DEV',
      type: 'TABLE',
      names: ['X', 'Y'],
      options: { includeStorage: false, includeComments: true },
    },
    null,
    async (object, view, options) => {
      if (object.name === 'X') throw new Error('ORA-01031');
      assert.equal(view, 'definition');
      assert.equal(options.includeStorage, false);
      assert.equal(options.includeComments, true);
      return { definition: 'CREATE TABLE "Y" (id NUMBER)' };
    },
  );
  assert.equal(rows[0].error, 'ORA-01031');
  assert.match(rows[1].definition, /CREATE TABLE/);
});

test('DDL compares column comments in a stable order', async () => {
  const table = { name: null, comment: 'Invoice footer' };
  const tax = { name: 'INV_CTVA', comment: 'VAT ID' };
  const amount = { name: 'INV_BASE', comment: "Value; user's\nbase" };
  const flag = { name: 'IS_SUPP_REVCHARGE', comment: 'Reverse charge' };
  const rows = [flag, tax, amount, table];
  for (const [engine, type] of [
    ['oracle', 'TABLE'],
    ['oracle', 'VIEW'],
    ['postgres', 'MATERIALIZED VIEW'],
  ]) {
    const config = comparisonOptions(
      { ...settings, engine, type, includeComments: true },
      engine,
    );
    const ddl = async (comments) => {
      const object = { schema: 'S', name: 'ISA_INVOICE_FOOTER', type };
      const definition = await generateDefinition(
        async (sql) =>
          sql.includes('pg_get_viewdef')
            ? [{ definition: 'SELECT 1' }]
            : comments,
        engine,
        object,
        { includeComments: true, includeSchema: true },
        async () => 'CREATE ' + type + ' "S"."ISA_INVOICE_FOOTER";',
      );
      return displayText({ definition }, config);
    };
    const source = await ddl(rows);
    const target = await ddl([table, amount, tax, flag]);
    assert.ok(compareText(target, source, config));
    assert.equal(target, source);
    assert.match(source, /Invoice footer[\s\S]*INV_BASE[\s\S]*INV_CTVA/);
    assert.match(source, /INV_BASE" IS 'Value; user''s\nbase';/);
    const changed = await ddl([
      table,
      amount,
      { ...tax, comment: 'VAT' },
      flag,
    ]);
    const missing = await ddl([table, amount, flag]);
    const keys = (text) => comparisonKeys(text, engine, 'S', config);
    const sourceKeys = keys(source);
    const lines = source.split('\n');
    for (const other of [changed, missing]) {
      assert.ok(!compareText(other, source, config));
      const diff = alignLines(keys(other), sourceKeys)
        .filter(([, i, change]) => change && i != null && sourceKeys[i])
        .map(([, i]) => lines[i]);
      assert.equal(diff.length, 1);
      assert.match(diff[0], /INV_CTVA/);
    }
  }
});

test('Oracle sequence counters and minimums are independent', () => {
  const base = 'CREATE SEQUENCE "MINVALUE 9" INCREMENT BY 2';
  const start = ' START WITH 999999999999999999999999990';
  const min = ' MINVALUE -999999999999999999999999991';
  const tail = ' MAXVALUE 999999999999999999999999999 CACHE 20;';
  const ddl = base + start + min + tail;
  const show = (flags, definition = ddl) =>
    displayText(
      { definition },
      { ...settings, sequence: { ...settings.sequence, ...flags } },
      'SEQUENCE',
    );
  assert.equal(show({}), base + tail);
  assert.equal(show({ compareCurrent: true }), base + start + tail);
  assert.equal(show({ compareMin: true }), base + min + tail);
  assert.equal(show({ compareCurrent: true, compareMin: true }), ddl);
  assert.equal(
    show({}, base + ' NOMINVALUE start\n with -123' + tail),
    base + tail,
  );
  assert.equal(displayText({ definition: ddl }, settings, 'TABLE'), ddl);
  assert.equal(show({}, base + ' CACHE 50;'), base + ' CACHE 50;');
  const comment = ' /* START WITH 1 MINVALUE -1 */;';
  assert.equal(show({}, base + comment), base + comment);
});

test('Oracle preview keeps ignored target values and quotes names', () => {
  const row = {
    type: 'SEQUENCE',
    status: 'different',
    source: {
      sequenceDdl: 'CREATE SEQUENCE DEV.S MINVALUE 3 START WITH 100 CACHE 30;',
    },
    target: {
      name: 'S"2',
      sequenceDdl:
        'CREATE SEQUENCE PROD."S""2" MINVALUE 1 START WITH 9 CACHE 20',
    },
  };
  const preview = (flags) =>
    sequencePreview(row, {
      ...settings,
      sequence: { ...settings.sequence, ...flags },
    });
  assert.equal(
    preview({}),
    'DROP SEQUENCE "PROD"."S""2";\n' +
      'CREATE SEQUENCE "PROD"."S""2" MINVALUE 1 START WITH 9 CACHE 30;',
  );
  assert.match(preview({ compareMin: true }), /MINVALUE 3 START WITH 9/);
  assert.match(preview({ compareCurrent: true }), /MINVALUE 1 START WITH 100/);
  assert.equal(
    preview({ recreate: false }),
    'ALTER SEQUENCE "PROD"."S""2" CACHE 30;',
  );
  row.source.sequenceDdl += ' DROP SEQUENCE DEV.S;';
  assert.equal(preview({}), null);
});

test('PostgreSQL sequence current value is separate from start', async () => {
  const read = async (sequence) => {
    const rows = await comparisonBatch(
      'postgres',
      {
        mode: 'definition',
        schema: 'src',
        type: 'SEQUENCE',
        names: ['ids'],
        options: { ignoreSchema: true, sequence },
      },
      null,
      async () => ({
        definition: JSON.stringify([
          {
            schemaname: 'src',
            last_value: 345,
            min_value: -1,
            start_value: 12,
            increment_by: 3,
          },
        ]),
      }),
      async () => [],
    );
    return JSON.parse(rows[0].definition);
  };
  const base = { start_value: 12, increment_by: 3 };
  assert.deepEqual(await read(settings.sequence), base);
  assert.deepEqual(await read({ compareCurrent: true, compareMin: false }), {
    ...base,
    last_value: 345,
  });
  assert.deepEqual(await read({ compareMin: true }), {
    ...base,
    min_value: -1,
  });
  assert.deepEqual(await read(), { ...base, min_value: -1 });
});

test('structure mode compares keys and optional comments', () => {
  const data = {
    columns: [
      { name: 'ID', type: 'NUMBER(9)', primaryKey: true, comment: 'primary' },
    ],
  };
  assert.equal(
    displayText(data, settings),
    '"ID" NUMBER(9) NOT NULL PRIMARY KEY',
  );
  assert.match(
    displayText(data, { includeComments: true }),
    /COMMENT 'primary'/,
  );
});
