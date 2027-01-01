import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparisonBatch } from '../server/comparison.js';
import {
  comparisonOptions,
  comparisonSettings,
  compareText,
  matchObjects,
} from '../client/comparison.js';
import { indexOptions, matchSystemIndexes } from '../client/oracle/indexes.js';
import { migrationScripts } from '../client/migrations.js';

const config = comparisonOptions(
  {
    ...comparisonSettings('dev'),
    engine: 'oracle',
    types: ['INDEX'],
    source: { session: 'dev', schema: 'DEV' },
    target: { session: 'prod', schema: 'PROD' },
  },
  'oracle',
);

function index(name, table = 'INVOICES', extra = {}) {
  return {
    name,
    table,
    kind: 'NORMAL',
    unique: 'UNIQUE',
    partitioned: 'NO',
    visibility: 'VISIBLE',
    columns: [
      ['ID', null, 'ASC'],
      ['CUSTOMER', null, 'DESC'],
    ],
    ...extra,
  };
}

async function pair(source, target, overrides = {}) {
  const options = { ...config, ...overrides };
  const catalog = (items) => items.map(({ name }) => ({ name, type: 'INDEX' }));
  const rows = matchObjects(catalog(source), catalog(target), options);
  return matchSystemIndexes(rows, options, async (id, path, body) => {
    assert.equal(body.mode, 'systemIndexKeys');
    assert.equal(path, 'compare');
    return (id === 'dev' ? source : target)
      .filter((entry) => entry.generated !== false)
      .map((entry) => ({ owner: body.schema, ...entry }));
  });
}

test('SYS_C numbers can be swapped, duplicated or absent', async () => {
  const rows = await pair(
    [
      index('SYS_C00127946'),
      index('SYS_C00127513', 'OTHER'),
      index('SYS_C00127524'),
    ],
    [index('SYS_C00127946', 'OTHER'), index('SYS_C00801626')],
  );
  assert.equal(rows.length, 3);
  const equal = rows.filter((row) => row.status === 'equal');
  assert.equal(equal.length, 2);
  assert.equal(
    equal.find((r) => r.source.name === 'SYS_C00127513').target.name,
    'SYS_C00127946',
  );
  assert.equal(new Set(equal.map((r) => r.target.name)).size, 2);
  assert.equal(rows.filter((r) => !r.target).length, 1);
});

test('tables, keys, direction and uniqueness must match', async () => {
  const first = index('SYS_C1');
  for (const change of [
    { table: 'ANOTHER_TABLE' },
    { owner: 'EXTERNAL' },
    { kind: 'BITMAP' },
    { unique: 'NONUNIQUE' },
    { columns: [...first.columns].reverse() },
    { columns: [['ID', null, 'DESC'], first.columns[1]] },
    { columns: [[null, 'UPPER("ID")', 'ASC']] },
    { columns: [['ID', null, 'ASC']] },
  ]) {
    const rows = await pair([first], [{ ...first, name: 'SYS_C2', ...change }]);
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => !r.target || !r.source));
  }
  const [unmatched] = await pair([first], []);
  assert.equal(
    migrationScripts({ ...unmatched, status: 'missingTarget' }, config),
    null,
  );
});

test('ordinary names, filters and opt-out keep their semantics', async () => {
  const source = [
    index('SYS_C12'),
    index('SYS_MANUAL', 'T', { generated: false }),
  ];
  const target = [
    index('SYS_C14'),
    index('SYS_USER', 'T', { generated: false }),
  ];
  assert.equal((await pair(source, target)).length, 3);
  assert.equal(
    (await pair(source, target, { ignoreSysIndexNames: false })).length,
    4,
  );
  assert.equal((await pair(source, target, { pattern: 'SYS_C*' })).length, 1);
  assert.equal((await pair(source, target, { exclude: 'SYS_C*' })).length, 2);
  const rows = [{ type: 'INDEX', source: { name: 'SYS_C1' } }];
  for (const opts of [
    { mode: 'names' },
    { engine: 'postgres' },
    { ignoreSysIndexNames: false },
  ])
    assert.equal(
      await matchSystemIndexes(rows, { ...config, ...opts }, () =>
        assert.fail('Unexpected catalog query'),
      ),
      rows,
    );
});

test('full DDL masks only the generated identifier in the header', async () => {
  const [row] = await pair([index('SYS_C1')], [index('SYS_C2')], {
    ignoreStorage: false,
  });
  assert.equal(row.status, undefined);
  const opts = indexOptions(row, config);
  const left = 'CREATE UNIQUE INDEX "PROD"."SYS_C2" ON "PROD"."T" ("ID")';
  const right = 'CREATE UNIQUE INDEX "DEV"."SYS_C1" ON "DEV"."T" ("ID")';
  assert.ok(compareText(left, right, opts, 'INDEX'));
  assert.ok(!compareText(left, right, config, 'INDEX'));
  assert.ok(!compareText(left.replace('"T"', '"U"'), right, opts, 'INDEX'));
  assert.ok(
    !compareText(
      left + ' TABLESPACE A',
      right + ' TABLESPACE B',
      opts,
      'INDEX',
    ),
  );
  assert.ok(
    !compareText(
      left.replace('"ID"', "'SYS_C2'"),
      right.replace('"ID"', "'SYS_C1'"),
      opts,
      'INDEX',
    ),
  );
});

test('Oracle loads ordered keys with one schema bind', async () => {
  let count = 0;
  const rows = await comparisonBatch(
    'oracle',
    {
      schema: 'DEV',
      type: 'INDEX',
      mode: 'systemIndexKeys',
    },
    async (sql, binds, limit) => {
      count++;
      assert.deepEqual(binds, ['DEV']);
      assert.equal(limit, Infinity);
      assert.match(sql, /i\.generated='Y'/);
      assert.match(sql, /ac\.generated='GENERATED NAME'/);
      assert.match(sql, /ORDER BY i\.index_name, c\.column_position/);
      const base = {
        index_name: 'SYS_C1',
        table_name: 'T',
        table_owner: 'DEV',
      };
      return [
        { ...base, column_name: 'ID', descend: 'ASC' },
        {
          ...base,
          column_name: 'SYS_NC01$',
          column_expression: 'UPPER("X")',
          descend: 'DESC',
        },
        { ...base, index_name: 'SYS_IL1$$', lob_column: 'PAYLOAD' },
      ];
    },
  );
  assert.equal(count, 1);
  assert.deepEqual(rows[0].columns, [
    ['ID', null, 'ASC'],
    [null, 'UPPER("X")', 'DESC'],
  ]);
  assert.deepEqual(rows[1].columns, [['PAYLOAD', null, null]]);
});
