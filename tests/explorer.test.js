import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import {
  buildObjectTree,
  mergeCatalogs,
  replaceObjectGroup,
} from '../src/explorer.js';
import {
  listOracleObjects,
  oracleObjectExists,
} from '../server/oracle-catalog.js';

const table = { schema: 'APP', name: 'CUSTOMERS', type: 'TABLE' };

test('merged schemas keep distinct objects and live source sessions', () => {
  const secondCopy = { ...table };
  const other = { ...table, schema: 'SALES' };
  const index = { ...table, type: 'INDEX' };
  const first = { objects: [table] };
  const second = { objects: [secondCopy, other, index] };
  const { schemas, sources, objects } = mergeCatalogs([
    { objects: [] },
    first,
    second,
  ]);
  assert.deepEqual([...schemas.keys()], ['APP', 'SALES']);
  assert.deepEqual(schemas.get('APP'), [first, second]);
  assert.deepEqual(objects, [table, other, index]);
  assert.equal(sources.get(table), first);
  assert.equal(sources.get(other), second);
  assert.equal(sources.get(index), second);
  assert.equal(mergeCatalogs([second]).sources.get(secondCopy), second);
});

test('refresh replaces only one type, including an empty category', () => {
  const view = { ...table, type: 'VIEW' };
  const other = { ...table, schema: 'OTHER' };
  const state = { objects: [table, view, other] };
  replaceObjectGroup(state, 'APP', 'TABLE', []);
  assert.deepEqual(state.objects, [view, other]);
  const { objects, emptyGroups } = mergeCatalogs([state]);
  const [schema] = buildObjectTree(objects, { emptyGroups });
  assert.equal(schema.groups[0].type, 'TABLE');
  assert.equal(schema.groups[0].items.length, 0);
  replaceObjectGroup(state, 'APP', 'TABLE', [table, view, other]);
  assert.deepEqual(state.objects, [view, other, table]);
  assert.equal(state.emptyGroups.size, 0);
});

test('catalog reports validity, activation and usability', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE all_objects (
        owner, object_name, object_type, status, subobject_name
      );
      CREATE TABLE all_indexes (owner, index_name, status);
      CREATE TABLE all_triggers (owner, trigger_name, status);
      INSERT INTO all_objects VALUES
        ('APP','T','TABLE','VALID',NULL),
        ('APP','P','PACKAGE BODY','INVALID',NULL),
        ('APP','V','VIEW','VALID',NULL),
        ('APP','I','INDEX','VALID',NULL),
        ('APP','TR','TRIGGER','INVALID',NULL);
      INSERT INTO all_indexes VALUES ('APP','I','UNUSABLE');
      INSERT INTO all_triggers VALUES
        ('OTHER','TR','ENABLED'), ('APP','TR','DISABLED');
    `);
    const records = (sql, binds) =>
      db
        .prepare(sql)
        .all(
          Object.fromEntries(binds.map((value, i) => [':' + (i + 1), value])),
        );
    const rows = await listOracleObjects(records, 'APP');
    assert.deepEqual(
      rows.map((r) => [r.name, r.status, r.activation]),
      [
        ['I', 'UNUSABLE', null],
        ['P', 'INVALID', null],
        ['T', null, null],
        ['TR', 'INVALID', 'DISABLED'],
        ['V', 'VALID', null],
      ],
    );
    db.exec("UPDATE all_triggers SET status='ENABLED' WHERE owner='APP'");
    const fresh = await listOracleObjects(records, 'APP', 'TRIGGER');
    assert.equal(fresh[0].activation, 'ENABLED');
  } finally {
    db.close();
  }
});

test('Oracle binds the object type before page bounds', async () => {
  const pages = [];
  const records = async (sql, binds, limit) => {
    assert.match(sql, /owner=:1 AND object_type=:2/);
    assert.match(sql, /catalog_row > :3 AND catalog_row <= :4/);
    pages.push(binds);
    return pages.length === 1 ? Array(limit).fill(table) : [];
  };
  await listOracleObjects(records, 'APP', 'PACKAGE BODY');
  assert.deepEqual(pages, [
    ['APP', 'PACKAGE BODY', 0, 2000],
    ['APP', 'PACKAGE BODY', 2000, 4000],
  ]);
});

test('Oracle pages another schema with a bound owner', async () => {
  const owner = "Report & 'quoted'";
  const rows = Array.from({ length: 2001 }, (_, index) => ({
    schema: owner,
    name: `T_${index}`,
    type: 'TABLE',
  }));
  const binds = [];
  const result = await listOracleObjects(async (sql, values) => {
    // Oracle SQL binds arrays in placeholder occurrence order, regardless
    // of numeric placeholder names. Resolve them as the driver does.
    const positions = [...sql.matchAll(/:(\d+)/g)].map((match) => match[1]);
    const bound = Object.fromEntries(
      positions.map((key, i) => [key, values[i]]),
    );
    const valueFor = (pattern) => bound[sql.match(pattern)[1]];
    assert.equal(valueFor(/owner=:(\d+)/), owner);
    const start = valueFor(/catalog_row > :(\d+)/);
    const end = valueFor(/catalog_row <= :(\d+)/);
    assert.equal(typeof start, 'number');
    assert.equal(typeof end, 'number');
    assert.ok(!sql.includes(owner));
    binds.push(values);
    return rows.slice(start, end);
  }, owner);
  assert.equal(result.length, 2001);
  assert.deepEqual(binds, [
    [owner, 0, 2000],
    [owner, 2000, 4000],
  ]);
});

test(
  'Oracle exposes views, triggers, types and ' +
    'package categories even when ' +
    'empty',
  () => {
    const [schema] = buildObjectTree([table], { databaseType: 'oracle' });
    assert.equal(schema.name, 'APP');
    for (const type of [
      'VIEW',
      'TRIGGER',
      'TYPE',
      'TYPE BODY',
      'PACKAGE',
      'PACKAGE BODY',
      'SYNONYM',
    ]) {
      assert.deepEqual(
        schema.groups.find((group) => group.type === type)?.items,
        [],
      );
    }
    assert.deepEqual(
      schema.groups.find((group) => group.type === 'TABLE').items,
      [table],
    );
  },
);

test(
  'all catalog types remain visible, including ' +
    'types outside the predefined ' +
    'list',
  () => {
    const objects = [
      table,
      { schema: 'APP', name: 'MY_TYPE_BODY', type: 'TYPE BODY' },
      { schema: 'APP', name: 'MY_RULE', type: 'RULE' },
    ];
    const [schema] = buildObjectTree(objects, { databaseType: 'oracle' });
    assert.equal(
      schema.groups.find((group) => group.type === 'TYPE BODY').items[0].name,
      'MY_TYPE_BODY',
    );
    assert.equal(
      schema.groups.find((group) => group.type === 'RULE').items[0].name,
      'MY_RULE',
    );
  },
);

test(
  'explorer search supports Czech labels, Oracle ' +
    'type names and object ' +
    'names',
  () => {
    const objects = [
      table,
      { schema: 'APP', name: 'ACTIVE_CUSTOMERS', type: 'VIEW' },
    ];
    for (const search of ['pohledy', 'VIEW', 'active_customers']) {
      const [schema] = buildObjectTree(objects, {
        databaseType: 'oracle',
        search,
      });
      assert.equal(
        schema.groups.find((group) => group.type === 'VIEW').items[0].name,
        'ACTIVE_CUSTOMERS',
      );
      assert.equal(
        schema.groups.some((group) => group.type === 'TABLE'),
        false,
      );
    }
    assert.deepEqual(
      buildObjectTree(objects, {
        databaseType: 'oracle',
        search: 'does_not_exist',
      }),
      [],
    );
  },
);

test(
  'SQLite and PostgreSQL keep only categories ' +
    'present in their ' +
    'catalogs',
  () => {
    for (const databaseType of ['sqlite', 'postgres']) {
      assert.deepEqual(
        buildObjectTree([table], { databaseType })[0].groups.map(
          (group) => group.type,
        ),
        ['TABLE'],
      );
    }
  },
);

test(
  'Oracle catalog retains types after the previous ' + '10000-row boundary',
  async () => {
    const data = Array.from({ length: 10003 }, (_, index) => ({
      schema: 'APP',
      name: `IDX_${index}`,
      type: 'INDEX',
    }));
    data.push(
      { schema: 'APP', name: 'TRG_1', type: 'TRIGGER' },
      { schema: 'APP', name: 'T_1', type: 'TYPE' },
      { schema: 'APP', name: 'V_1', type: 'VIEW' },
    );
    const pages = [];
    const result = await listOracleObjects(async (sql, [start, end], limit) => {
      assert.equal(limit, 2000);
      assert.ok(end - start <= 10000);
      pages.push([start, end]);
      return data.slice(start, end);
    });
    assert.equal(result.length, 10006);
    for (const type of ['VIEW', 'TRIGGER', 'TYPE'])
      assert.ok(result.some((object) => object.type === type));
    assert.equal(pages.length, 6);
  },
);

test(
  'Oracle pagination ends when the final full page ' +
    'is followed by an empty ' +
    'page',
  async () => {
    const data = Array.from({ length: 4000 }, (_, index) => ({
      ...table,
      name: `T_${index}`,
    }));
    let requests = 0;
    const result = await listOracleObjects(async (sql, [start, end]) => {
      requests++;
      return data.slice(start, end);
    });
    assert.equal(result.length, 4000);
    assert.equal(requests, 3);
  },
);

test(
  'Oracle detail lookup verifies only the ' +
    'requested object using bound ' +
    'values',
  async () => {
    const object = { schema: 'APP', name: 'AFTER_LIMIT', type: 'TYPE BODY' };
    assert.equal(
      await oracleObjectExists(async (sql, binds, limit) => {
        assert.deepEqual(binds, ['APP', 'AFTER_LIMIT', 'TYPE BODY']);
        assert.equal(limit, 1);
        return [{ found: 1 }];
      }, object),
      true,
    );
    assert.equal(await oracleObjectExists(async () => [], object), false);
  },
);
