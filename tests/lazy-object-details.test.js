import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import oracledb from 'oracledb';
import { connectAdapter } from '../server/adapters.js';

test(
  'SQLite structure and definition issue only SQL ' +
    'required by the requested ' +
    'tab',
  async () => {
    const directory = mkdtempSync(join(tmpdir(), 'sqldb-lazy-')),
      filename = join(directory, 'db.sqlite'),
      db = new DatabaseSync(filename);
    db.exec(
      'CREATE TABLE sample(id INTEGER PRIMARY KEY, title ' +
        'VARCHAR(100)); CREATE TRIGGER sample_insert AFTER INSERT ON ' +
        'sample BEGIN SELECT 1; END;',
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
      sql.length = 0;
      const structure = await adapter.details(
        { schema: 'main', name: 'sample', type: 'TABLE' },
        'structure',
      );
      assert.equal(structure.columns[1].type, 'VARCHAR(100)');
      assert.equal(structure.definition, undefined);
      assert.ok(sql.some((text) => text.includes('pragma_table_xinfo')));
      assert.ok(
        !sql.some((text) => text.startsWith('SELECT sql FROM sqlite_schema')),
      );
      sql.length = 0;
      const definition = await adapter.details(
        { schema: 'main', name: 'sample', type: 'TABLE' },
        'definition',
      );
      assert.match(definition.definition, /CREATE TABLE sample/);
      assert.equal(definition.columns, undefined);
      assert.ok(!sql.some((text) => text.includes('pragma_table_xinfo')));
      sql.length = 0;
      const trigger = await adapter.details({
        schema: 'main',
        name: 'sample_insert',
        type: 'TRIGGER',
      });
      assert.match(trigger.definition, /CREATE TRIGGER/);
      assert.ok(!sql.some((text) => text.includes('pragma_table_xinfo')));
      sql.length = 0;
      const empty = await adapter.details(
        { schema: 'main', name: 'sample_insert', type: 'TRIGGER' },
        'structure',
      );
      assert.deepEqual(empty.columns, []);
      assert.ok(
        !sql.some((text) => text.startsWith('SELECT sql FROM sqlite_schema')),
      );
    } finally {
      await adapter?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

test(
  'Oracle structure never fetches DDL and ' +
    'definition never loads columns or ' +
    'comments',
  async (context) => {
    const statements = [];
    function result(record) {
      const entries = Object.entries(record);
      return {
        metaData: entries.map(([name]) => ({ name })),
        resultSet: {
          async getRows() {
            return [entries.map(([, value]) => value)];
          },
          async close() {},
        },
      };
    }
    const db = {
      async execute(sql) {
        statements.push(sql);
        if (sql.includes('all_objects')) return result({ found: 1 });
        if (sql.includes('dbms_metadata_transform_params'))
          throw Object.assign(new Error('ORA-00942'), { errorNum: 942 });
        if (sql.includes('all_tab_columns'))
          return result({
            name: 'TITLE',
            type: 'VARCHAR2',
            char_length: 100,
            char_used: 'C',
            data_length: 400,
            nullable: 'Y',
            primarykey: 0,
            comment: 'Title',
          });
        if (sql.includes('all_tab_comments'))
          return result({ comment: 'Sample table' });
        if (sql.includes('DBMS_METADATA'))
          return result({
            definition: 'CREATE TABLE sample(title VARCHAR2(100 CHAR));',
          });
        throw new Error('Unexpected SQL');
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
        readOnly: false,
      },
      '',
    );
    const object = { schema: 'APP', name: 'SAMPLE', type: 'TABLE' };
    try {
      const structure = await adapter.details(object, 'structure');
      assert.equal(structure.columns[0].type, 'VARCHAR2(100 CHAR)');
      assert.equal(structure.comment, 'Sample table');
      assert.ok(
        !statements.some(
          (sql) => sql.includes('DBMS_METADATA') || sql.includes('all_source'),
        ),
      );
      statements.length = 0;
      const definition = await adapter.details(object, 'definition');
      assert.match(definition.definition, /CREATE TABLE/);
      assert.equal(definition.oracleCatalog.fallback, true);
      assert.ok(statements.some((sql) => sql.includes('DBMS_METADATA')));
      assert.ok(
        !statements.some((sql) =>
          /all_tab_columns|all_col_comments|all_tab_comments/.test(sql),
        ),
      );
      statements.length = 0;
      const trigger = await adapter.details({ ...object, type: 'TRIGGER' });
      assert.match(trigger.definition, /CREATE TABLE/);
      assert.ok(!statements.some((sql) => sql.includes('all_tab_columns')));
    } finally {
      await adapter.close();
    }
  },
);
