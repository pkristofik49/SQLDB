import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tableTriggers, tableIndexes } from '../server/table-objects.js';
import { connectAdapter } from '../server/adapters.js';

test(
  'real SQLite table tabs filter associated ' +
    'objects, include implicit indexes and preserve ' +
    'key ordering',
  async () => {
    const directory = mkdtempSync(join(tmpdir(), 'sqldb-table-tabs-')),
      filename = join(directory, 'db.sqlite'),
      db = new DatabaseSync(filename);
    const name = 'Target "table\'',
      quoted = `"${name.replaceAll('"', '""')}"`;
    db.exec(
      'CREATE TABLE ' +
        quoted +
        '(id INTEGER, code TEXT UNIQUE, PRIMARY ' +
        'KEY(id,code));\n    CREATE TABLE other(id ' +
        'INTEGER);\n    CREATE INDEX idx_combo ON ' +
        quoted +
        '(code DESC,id);\n    CREATE INDEX idx_expr ON ' +
        quoted +
        '(lower(code));\n    CREATE INDEX idx_other ON ' +
        'other(id);\n    CREATE TRIGGER trg_target AFTER ' +
        'INSERT ON ' +
        quoted +
        ' BEGIN SELECT 1; END;\n    CREATE TRIGGER ' +
        'trg_other AFTER INSERT ON other BEGIN SELECT 1; ' +
        'END;',
    );
    db.close();
    const sql = [];
    let adapter;
    try {
      adapter = await connectAdapter(
        { type: 'sqlite', filename, readOnly: true },
        '',
        (entry) => {
          if (entry.state === 'success') sql.push(entry.sql);
        },
      );
      const object = { schema: 'main', name, type: 'TABLE' };
      const triggers = await adapter.details(object, 'triggers');
      assert.deepEqual(triggers.triggers, [
        { name: 'trg_target', schema: 'main', status: 'ENABLED' },
      ]);
      assert.equal(triggers.definition, undefined);
      assert.equal(triggers.columns, undefined);
      assert.ok(
        !sql.some(
          (text) =>
            text.includes('pragma_index_list') ||
            text.includes('pragma_table_xinfo') ||
            text.startsWith('SELECT sql FROM'),
        ),
      );
      sql.length = 0;
      const { indexes } = await adapter.details(object, 'indexes');
      assert.equal(indexes.length, 4);
      assert.ok(!indexes.some((item) => item.name === 'idx_other'));
      assert.deepEqual(
        indexes.find((item) => item.name === 'idx_combo').columns,
        ['"code" DESC', '"id"'],
      );
      assert.equal(
        indexes.find((item) => item.name === 'idx_combo').canOpenDefinition,
        true,
      );
      assert.deepEqual(
        indexes.find((item) => item.name === 'idx_expr').columns,
        ['(expression)'],
      );
      const implicit = indexes.filter(
        (item) => item.canOpenDefinition === false,
      );
      assert.equal(implicit.length, 2);
      assert.ok(implicit.every((item) => item.unique));
      assert.equal(implicit.filter((item) => item.primaryKey).length, 1);
      assert.ok(
        !sql.some(
          (text) =>
            text.includes("type='trigger'") ||
            text.includes('pragma_table_xinfo') ||
            text.startsWith('SELECT sql FROM'),
        ),
      );
      const empty = await adapter.details(
        { schema: 'main', name: 'other', type: 'TABLE' },
        'indexes',
      );
      assert.deepEqual(empty.indexes[0].columns, ['"id"']);
      await assert.rejects(
        adapter.details({ ...object, type: 'VIEW' }, 'indexes'),
      );
    } finally {
      await adapter?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

test(
  'Oracle table tabs bind the table owner and ' +
    'combine ordered index expressions by index ' +
    'owner',
  async () => {
    const calls = [],
      object = { schema: 'Other owner', name: "Table'--" };
    const records = async (sql, binds) => {
      calls.push({ sql, binds });
      if (sql.includes('all_triggers'))
        return [
          {
            schema: 'TRG_OWNER',
            name: 'T',
            status: 'DISABLED',
            timing: 'BEFORE EACH ROW',
            event: 'INSERT OR UPDATE',
          },
        ];
      if (sql.includes('all_indexes'))
        return [
          {
            schema: 'A',
            name: 'IDX',
            kind: 'NORMAL',
            uniqueness: 'UNIQUE',
            primarykey: 1,
            status: 'VALID',
          },
          {
            schema: 'B',
            name: 'IDX',
            kind: 'FUNCTION-BASED NORMAL',
            uniqueness: 'NONUNIQUE',
            primarykey: 0,
            status: 'VALID',
          },
        ];
      return [
        {
          index_owner: 'A',
          index_name: 'IDX',
          column_name: 'CODE',
          descend: 'ASC',
        },
        {
          index_owner: 'A',
          index_name: 'IDX',
          column_name: 'ID',
          descend: 'DESC',
        },
        {
          index_owner: 'B',
          index_name: 'IDX',
          column_name: 'SYS_NC',
          expression: 'UPPER("CODE")',
          descend: 'ASC',
        },
      ];
    };
    const triggers = await tableTriggers(records, 'oracle', object);
    assert.equal(triggers[0].status, 'DISABLED');
    const indexes = await tableIndexes(records, 'oracle', object);
    assert.deepEqual(indexes[0].columns, ['"CODE"', '"ID" DESC']);
    assert.equal(indexes[0].primaryKey, true);
    assert.equal(indexes[0].unique, true);
    assert.deepEqual(indexes[1].columns, ['UPPER("CODE")']);
    assert.equal(indexes[1].unique, false);
    for (const call of calls) {
      assert.deepEqual(call.binds, [object.schema, object.name]);
      assert.ok(!call.sql.includes(object.name));
    }
    assert.match(calls[0].sql, /table_owner=:1 AND table_name=:2/);
    assert.match(calls[1].sql, /i.table_owner=:1 AND i.table_name=:2/);
    assert.deepEqual(await tableIndexes(async () => [], 'oracle', object), []);
  },
);

test(
  'PostgreSQL table tabs preserve trigger ' +
    'identities and index expressions without ' +
    'fetching complete ' +
    'DDL',
  async () => {
    const calls = [],
      object = { schema: 'custom', name: 'Target' };
    const records = async (sql, binds) => {
      calls.push({ sql, binds });
      return sql.includes('pg_trigger')
        ? [
            { schema: 'custom', name: 'trg', enabled: 'O', flags: 7 },
            { schema: 'custom', name: 'off', enabled: 'D', flags: 24 },
          ]
        : [
            {
              schema: 'custom',
              name: 'idx',
              kind: 'btree',
              unique: true,
              primarykey: true,
              status: 'VALID',
              columns: ['lower(code)', 'id DESC'],
            },
          ];
    };
    const triggers = await tableTriggers(records, 'postgres', object);
    assert.equal(triggers[0].objectName, 'trg ON Target');
    assert.equal(triggers[0].timing, 'BEFORE EACH ROW');
    assert.equal(triggers[0].event, 'INSERT');
    assert.equal(triggers[1].status, 'DISABLED');
    assert.equal(triggers[1].event, 'DELETE OR UPDATE');
    const indexes = await tableIndexes(records, 'postgres', object);
    assert.equal(indexes[0].primaryKey, true);
    assert.deepEqual(indexes[0].columns, ['lower(code)', 'id DESC']);
    assert.match(calls[1].sql, /pg_get_indexdef\(i.indexrelid,k,true\)/);
    assert.ok(!calls.some((call) => call.sql.includes('pg_get_triggerdef')));
    for (const call of calls)
      assert.deepEqual(call.binds, [object.schema, object.name]);
  },
);
