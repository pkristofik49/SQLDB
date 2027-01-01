import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  defaultDefinitionOptions as defaults,
  normalizeDefinitionOptions,
  definitionCapabilities,
} from '../shared/definition-options.js';
import { generateDefinition } from '../server/definition-generator.js';
import { omitSchema } from '../server/definition-sql.js';
import { oracleDefinition } from '../server/oracle/transforms.js';
import { createQueryObserver } from '../server/query-activity.js';
import { connectAdapter } from '../server/adapters.js';

test('definition options reject unexpected values', () => {
  for (const value of [
    null,
    [],
    false,
    { includeSchema: 'false' },
    { transforms: [] },
    { transforms: { PRETTY: {} } },
    { transforms: { 'X;': true } },
    { sql: 'DROP TABLE example' },
  ])
    assert.throws(() => normalizeDefinitionOptions(value));
  assert.equal(
    normalizeDefinitionOptions({ includeSchema: false }).includeConstraints,
    true,
  );
  assert.deepEqual(definitionCapabilities('sqlite', 'TABLE'), [
    'includeIndexes',
  ]);
  assert.deepEqual(definitionCapabilities('postgres', 'FUNCTION'), []);
});

test('Oracle DDL flags and LOB cleanup', async () => {
  const events = [],
    calls = [];
  let destroyed = false;
  const db = {
    async execute(sql, binds, options) {
      calls.push({ sql, binds, options });
      return {
        outBinds: {
          ddl: {
            async getData() {
              return '\r\n\t  CREATE TABLE "T" (\n  id NUMBER\n);\n';
            },
            destroy() {
              destroyed = true;
            },
          },
        },
      };
    },
  };
  const ddl = await oracleDefinition(
    db,
    createQueryObserver((event) => events.push(event)),
    { schema: "Owner'", name: 'T', type: 'TABLE' },
    {
      ...defaults,
      includeSchema: false,
      includeConstraints: false,
      includeStorage: false,
    },
  );
  assert.equal(ddl, 'CREATE TABLE "T" (\n  id NUMBER\n);\n');
  assert.equal(destroyed, true);
  const { binds } = calls[0];
  assert.deepEqual(
    Object.fromEntries(
      [0, 1, 2, 3, 4].map((i) => [binds['param' + i], binds['val' + i]]),
    ),
    {
      EMIT_SCHEMA: 0,
      CONSTRAINTS: 0,
      REF_CONSTRAINTS: 0,
      SEGMENT_ATTRIBUTES: 0,
      SQLTERMINATOR: 1,
    },
  );
  assert.equal(calls[0].options.autoCommit, false);
  assert.doesNotMatch(calls[0].sql, /SESSION_TRANSFORM|Owner'/);
  for (const [, name] of calls[0].sql.matchAll(/:(\w+)/g))
    assert.ok(Object.hasOwn(calls[0].binds, name));
  assert.equal(events.at(-1).state, 'success');
  assert.ok(events.every((event) => event.source === 'internal'));
  await assert.rejects(
    () =>
      oracleDefinition(
        {
          async execute() {
            throw new Error('Insufficient metadata privileges');
          },
        },
        createQueryObserver(),
        { schema: 'A', name: 'T', type: 'TABLE' },
        defaults,
      ),
    /Insufficient metadata privileges/,
  );
});

test('Oracle DDL includes optional indexes and comments', async () => {
  const calls = [],
    fetched = [];
  const object = { schema: 'Owner', name: 'Ta"ble', type: 'TABLE' };
  const records = async (sql, binds) => {
    calls.push({ sql, binds });
    if (sql.includes('all_indexes')) return [{ schema: 'Owner', name: 'IDX' }];
    if (sql.includes('all_tab_comments'))
      return [
        { name: null, comment: "Customer's table\nOwner.T" },
        { name: 'na"me', comment: 'Column detail' },
      ];
    throw new Error('Unexpected metadata query');
  };
  const fetch = async (target, options) => {
    fetched.push({ target, options });
    return `CREATE ${target.type} "${target.name}";`;
  };
  const ddl = await generateDefinition(
    records,
    'oracle',
    object,
    {
      ...defaults,
      includeSchema: false,
      includeIndexes: true,
      includeComments: true,
    },
    fetch,
  );
  assert.equal(fetched.length, 2);
  assert.equal(fetched[1].target.type, 'INDEX');
  assert.equal(fetched[1].options.includeSchema, false);
  assert.match(calls[0].sql, /NOT EXISTS/);
  assert.deepEqual(calls[0].binds, ['Owner', 'Ta"ble']);
  assert.match(ddl, /COMMENT ON TABLE "Ta""ble" IS 'Customer''s table/);
  assert.match(ddl, /COMMENT ON COLUMN "Ta""ble"\."na""me"/);
  fetched.length = calls.length = 0;
  await generateDefinition(records, 'oracle', object, defaults, fetch);
  assert.equal(fetched.length, 1);
  assert.equal(calls.length, 0);
});

test('Postgres index schema removal preserves literals and comments', () => {
  const sql = `CREATE INDEX idx ON "Owner"."T" ("Owner".fn('Owner.T'))
WHERE value = E'Owner.\\\'T' AND other = $$Owner.T$$
/* Owner.T /* nested */ */ -- Owner.T
`;
  const result = omitSchema(sql, 'Owner');
  assert.ok(result.includes('ON "T" (fn(\'Owner.T\'))'));
  assert.ok(result.includes("E'Owner.\\\'T'"));
  assert.ok(result.includes('$$Owner.T$$'));
  assert.ok(result.includes('/* Owner.T /* nested */ */ -- Owner.T'));
  assert.equal(
    omitSchema('CREATE INDEX i ON other.t (id)', 'owner'),
    'CREATE INDEX i ON other.t (id)',
  );
});

test('Postgres optional constraints, indexes and comments', async () => {
  const calls = [];
  const records = async (sql, binds) => {
    calls.push({ sql, binds });
    if (sql.includes('obj_description'))
      return [{ name: null, comment: "It's T" }];
    if (sql.includes('pg_attribute'))
      return [
        {
          name: 'id',
          type: 'integer',
          nullable: false,
          primarykey: true,
          defaultvalue: '0',
        },
      ];
    if (sql.includes('pg_get_constraintdef'))
      return [
        {
          name: 'pk',
          definition: 'PRIMARY KEY (id)',
        },
      ];
    if (sql.includes('pg_get_indexdef'))
      return [
        {
          definition: 'CREATE INDEX idx ON "Owner"."T" (id)',
        },
      ];
    throw new Error('Unexpected query');
  };
  const object = { schema: 'Owner', name: 'T', type: 'TABLE' };
  const ddl = await generateDefinition(records, 'postgres', object, {
    ...defaults,
    includeSchema: false,
    includeIndexes: true,
    includeComments: true,
  });
  assert.match(ddl, /CREATE TABLE "T"/);
  assert.match(ddl, /CONSTRAINT "pk" PRIMARY KEY/);
  assert.match(ddl, /CREATE INDEX idx ON "T"/);
  assert.match(ddl, /COMMENT ON TABLE "T" IS 'It''s T'/);
  assert.doesNotMatch(ddl, /"Owner"\./);
  calls.length = 0;
  const bare = await generateDefinition(records, 'postgres', object, {
    ...defaults,
    includeConstraints: false,
  });
  assert.match(bare, /CREATE TABLE "Owner"\."T"/);
  assert.doesNotMatch(bare, /CONSTRAINT|CREATE INDEX|COMMENT ON/);
  assert.equal(calls.length, 1);
});

test('SQLite includes standalone indexes only when requested', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-ddl-'));
  const filename = join(directory, 'db.sqlite');
  const db = new DatabaseSync(filename);
  db.exec(
    'CREATE TABLE sample(id INTEGER PRIMARY KEY, title TEXT UNIQUE);' +
      'CREATE INDEX idx_title ON sample(title) WHERE title IS NOT NULL;',
  );
  db.close();
  const adapter = await connectAdapter(
    { type: 'sqlite', filename, readOnly: true },
    '',
  );
  try {
    const object = { schema: 'main', name: 'sample', type: 'TABLE' };
    const bare = await adapter.details(object, 'definition', defaults);
    assert.doesNotMatch(bare.definition, /CREATE INDEX/);
    const full = await adapter.details(object, 'definition', {
      ...defaults,
      includeIndexes: true,
    });
    assert.match(full.definition, /CREATE INDEX idx_title/);
    assert.match(full.definition, /WHERE title IS NOT NULL/);
    assert.doesNotMatch(full.definition, /sqlite_autoindex/);
    const target = new DatabaseSync(':memory:');
    try {
      target.exec(full.definition);
    } finally {
      target.close();
    }
  } finally {
    await adapter.close();
    rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  }
});
