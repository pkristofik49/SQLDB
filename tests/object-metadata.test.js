import { postgresStructure } from '../server/postgres/metadata.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOracleType,
  oracleStructure,
} from '../server/oracle/metadata.js';

test(
  'Oracle character types retain declared ' +
    'character or byte length rather than storage ' +
    'size',
  () => {
    for (const [metadata, expected] of [
      [
        {
          type: 'VARCHAR2',
          char_used: 'C',
          char_length: 100,
          data_length: 400,
        },
        'VARCHAR2(100 CHAR)',
      ],
      [
        {
          type: 'VARCHAR2',
          char_used: 'B',
          char_length: 100,
          data_length: 100,
        },
        'VARCHAR2(100 BYTE)',
      ],
      [
        { type: 'CHAR', char_used: 'C', char_length: 4, data_length: 16 },
        'CHAR(4 CHAR)',
      ],
      [
        { type: 'NVARCHAR2', char_length: 100, data_length: 200 },
        'NVARCHAR2(100)',
      ],
      [{ type: 'NCHAR', char_length: 10, data_length: 20 }, 'NCHAR(10)'],
      [{ type: 'VARCHAR2' }, 'VARCHAR2'],
    ])
      assert.equal(formatOracleType(metadata), expected);
  },
);

test(
  'Oracle numeric, binary and temporal modifiers ' +
    'preserve catalog ' +
    'semantics',
  () => {
    for (const [metadata, expected] of [
      [{ type: 'NUMBER', data_precision: 12, data_scale: 2 }, 'NUMBER(12,2)'],
      [{ type: 'NUMBER', data_precision: 9, data_scale: 0 }, 'NUMBER(9,0)'],
      [{ type: 'NUMBER', data_precision: 9, data_scale: -2 }, 'NUMBER(9,-2)'],
      [{ type: 'NUMBER', data_precision: null, data_scale: 3 }, 'NUMBER(*,3)'],
      [
        {
          type: 'NUMBER',
          data_precision: null,
          data_scale: null,
          data_length: 22,
        },
        'NUMBER',
      ],
      [{ type: 'FLOAT', data_precision: 126 }, 'FLOAT(126)'],
      [{ type: 'RAW', data_length: 32 }, 'RAW(32)'],
      [{ type: 'UROWID', data_length: 4000 }, 'UROWID(4000)'],
      [
        { type: 'TIMESTAMP(6) WITH TIME ZONE', data_scale: 6, data_length: 13 },
        'TIMESTAMP(6) WITH TIME ZONE',
      ],
      [
        { type: 'INTERVAL DAY(2) TO SECOND(6)', data_scale: 6 },
        'INTERVAL DAY(2) TO SECOND(6)',
      ],
      [{ type: 'DATE', data_length: 7 }, 'DATE'],
      [{ type: 'CLOB', data_length: 4000 }, 'CLOB'],
    ])
      assert.equal(formatOracleType(metadata), expected);
  },
);

test(
  'Oracle structures include comments, full types ' +
    'and constraints using schema-bound catalog ' +
    'lookups',
  async () => {
    const calls = [],
      object = { schema: 'Other owner', name: 'A "table\' --', type: 'VIEW' };
    const records = async (sql, binds) => {
      calls.push({ sql, binds });
      return sql.includes('all_tab_columns')
        ? [
            {
              name: 'NAME',
              position: 2,
              type: 'VARCHAR2',
              char_used: 'C',
              char_length: 100,
              data_length: 400,
              nullable: 'Y',
              primarykey: 0,
              defaultvalue: "'default'",
              comment: 'Name\nwith detail',
            },
            {
              name: 'ID',
              type: 'NUMBER',
              data_precision: 12,
              data_scale: 0,
              nullable: 'N',
              primarykey: 1,
              defaultvalue: null,
              comment: null,
            },
          ]
        : [{ comment: 'Comment of the view' }];
    };
    const result = await oracleStructure(records, object);
    assert.equal(result.comment, 'Comment of the view');
    assert.equal(result.columns[0].type, 'VARCHAR2(100 CHAR)');
    assert.equal(result.columns[0].position, 2);
    assert.match(calls[0].sql, /c.column_id AS "position"/);
    assert.equal(result.columns[0].comment, 'Name\nwith detail');
    assert.equal(result.columns[0].defaultValue, "'default'");
    assert.equal(result.columns[1].primaryKey, true);
    assert.equal(result.columns[1].nullable, false);
    assert.equal(result.columns[1].comment, null);
    assert.match(
      calls[0].sql,
      new RegExp(
        'cm.owner=c.owner AND cm.table_name=c.table_name ' +
          'AND cm.column_name=c.column_name',
        '',
      ),
    );
    assert.match(calls[0].sql, /WHERE c.owner=:1 AND c.table_name=:2/);
    assert.match(calls[1].sql, /all_tab_comments/);
    for (const call of calls) {
      assert.deepEqual(call.binds, [object.schema, object.name]);
      assert.ok(!call.sql.includes(object.name));
    }
    assert.deepEqual(await oracleStructure(async () => [], object), {
      columns: [],
      comment: null,
    });
  },
);

test(
  'PostgreSQL structure preserves format_type ' +
    'dimensions and uses catalog comment ' +
    'functions',
  async () => {
    const calls = [],
      object = { schema: 'Custom schema', name: 'view_name' };
    const result = await postgresStructure(async (sql, binds) => {
      calls.push({ sql, binds });
      return sql.includes('pg_attribute')
        ? [
            {
              name: 'name',
              position: 3,
              type: 'character varying(100)',
              nullable: true,
              primarykey: false,
              defaultvalue: null,
              comment: 'Column comment',
            },
          ]
        : [{ comment: 'View comment' }];
    }, object);
    assert.equal(result.columns[0].type, 'character varying(100)');
    assert.equal(result.columns[0].position, 3);
    assert.match(calls[0].sql, /a.attnum AS position/);
    assert.equal(result.columns[0].comment, 'Column comment');
    assert.equal(result.comment, 'View comment');
    assert.match(calls[0].sql, /format_type\(a.atttypid,a.atttypmod\)/);
    assert.match(calls[0].sql, /col_description\(c.oid,a.attnum\)/);
    assert.match(calls[1].sql, /obj_description\(c.oid,'pg_class'\)/);
    for (const call of calls)
      assert.deepEqual(call.binds, [object.schema, object.name]);
  },
);

test(
  'PostgreSQL table DDL can obtain required ' +
    'columns without loading ' +
    'comments',
  async () => {
    const calls = [];
    await postgresStructure(
      async (sql) => {
        calls.push(sql);
        return [];
      },
      { schema: 'public', name: 'sample' },
      { includeComments: false },
    );
    assert.equal(calls.length, 1);
    assert.match(calls[0], /format_type/);
    assert.doesNotMatch(calls[0], /col_description|obj_description/);
  },
);
