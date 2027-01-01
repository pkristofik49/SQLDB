import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { comparisonOptions, comparisonSettings } from '../client/comparison.js';
import { migrationScripts } from '../client/migrations.js';

function scripts(source, target, type = 'TABLE', engine = 'oracle', opts = {}) {
  const settings = { ...comparisonSettings('a'), engine, ...opts };
  const schema = (s) => (engine === 'sqlite' ? 'main' : s);
  settings.source.schema = schema('DEV');
  settings.target.schema = schema('PROD');
  const item = (definition, name) =>
    definition == null
      ? null
      : {
          name,
          metadata:
            typeof definition === 'string' ? { definition } : definition,
        };
  return migrationScripts(
    {
      type,
      status: !source
        ? 'missingSource'
        : !target
          ? 'missingTarget'
          : 'different',
      source: item(source, 'A'),
      target: item(target, 'B'),
    },
    comparisonOptions(settings, engine),
  );
}

test('Oracle migrations use the right object and preserve comment text', () => {
  const source = [
    'CREATE TABLE "DEV"."A" (id NUMBER(10) NOT NULL ENABLE,',
    '"C""1" VARCHAR2(100 CHAR) DEFAULT \'it\'\'s, fine; DEV.A\',',
    'CONSTRAINT "A_FK" FOREIGN KEY (id) REFERENCES "DEV"."P"(id));',
    "COMMENT ON TABLE DEV.A IS 'New; it''s\nDEV.A';",
    'COMMENT ON COLUMN DEV.A."C""1" IS \'New column\';',
  ].join('\n');
  const target = [
    'CREATE TABLE PROD.B (id NUMBER(8), obsolete DATE) NO INMEMORY;',
    "COMMENT ON COLUMN PROD.B.obsolete IS 'old';",
    "COMMENT ON COLUMN PROD.B.id IS 'Remove me';",
  ].join('\n');
  const [left, right] = scripts(source, target);
  assert.equal(left.key, 'target');
  assert.equal(left.partial, false);
  assert.match(left.sql, /"PROD"\."B" MODIFY \("ID" NUMBER\(10\) NOT NULL\);/);
  assert.ok(left.sql.includes('ADD ("C""1" VARCHAR2(100 CHAR)'));
  assert.ok(left.sql.includes("DEFAULT 'it''s, fine; DEV.A'"));
  assert.match(left.sql, /REFERENCES "PROD"\."P"\(id\)/);
  assert.match(left.sql, /DROP COLUMN "OBSOLETE"/);
  assert.doesNotMatch(left.sql, /OBSOLETE" IS/);
  assert.ok(left.sql.includes('COMMENT ON COLUMN "PROD"."B"."ID" IS \'\';'));
  assert.ok(left.sql.includes("IS 'New; it''s\nDEV.A';"));
  assert.match(right.sql, /"DEV"\."A" DROP CONSTRAINT "A_FK"/);
  assert.match(right.sql, /DROP COLUMN "C""1"/);
  assert.match(right.sql, /MODIFY \("ID" NUMBER\(8\) NULL\)/);
  assert.match(right.sql, /COMMENT ON TABLE "DEV"\."A" IS ''/);
  assert.equal(right.destructive, true);
});

test('Postgres emits column changes and clears dropped comments', () => {
  const source = 'CREATE TABLE "A" ("id" bigint DEFAULT 1 NOT NULL, x text);';
  const target =
    'CREATE TABLE "B" ("id" integer);' + 'COMMENT ON TABLE "B" IS \'removed\';';
  const [left, right] = scripts(source, target, 'TABLE', 'postgres');
  assert.match(left.sql, /ALTER COLUMN "id" TYPE bigint;/);
  assert.match(left.sql, /ALTER COLUMN "id" SET DEFAULT 1;/);
  assert.match(left.sql, /ALTER COLUMN "id" SET NOT NULL;/);
  assert.match(left.sql, /ADD COLUMN "x" text;/);
  assert.match(left.sql, /COMMENT ON TABLE "PROD"\."B" IS NULL;/);
  assert.match(right.sql, /ALTER COLUMN "id" DROP DEFAULT;/);
  assert.match(right.sql, /ALTER COLUMN "id" DROP NOT NULL;/);
});

test('either side can be missing and indexes change schema safely', () => {
  const ddl = 'CREATE UNIQUE INDEX DEV.A ON DEV.T (id);';
  const [left, right] = scripts(ddl, null, 'INDEX');
  assert.equal(left.sql, 'CREATE UNIQUE INDEX "PROD"."A" ON "PROD".T (id);');
  assert.equal(right.sql, 'DROP INDEX "DEV"."A";');
  const [drop, create] = scripts(null, 'CREATE TABLE PROD.B (n NUMBER);');
  assert.equal(drop.sql, 'DROP TABLE "PROD"."B";');
  assert.equal(create.sql, 'CREATE TABLE "DEV"."B" (n NUMBER);');
  const [pg] = scripts('CREATE INDEX idx ON t (id)', null, 'INDEX', 'postgres');
  assert.equal(pg.sql, 'CREATE INDEX "A" ON "PROD".t (id);');
});

test('sequence flags work in both directions', () => {
  const a = 'CREATE SEQUENCE DEV.A MINVALUE 3 START WITH 100 CACHE 30;';
  const b = 'CREATE SEQUENCE PROD.B MINVALUE 1 START WITH 9 CACHE 20;';
  const [left, right] = scripts(a, b, 'SEQUENCE');
  assert.match(left.sql, /"PROD"\."B" MINVALUE 1 START WITH 9 CACHE 30/);
  assert.match(right.sql, /"DEV"\."A" MINVALUE 3 START WITH 100 CACHE 20/);
  const pg = (cache_size) =>
    JSON.stringify({
      data_type: 'bigint',
      cache_size,
      start_value: 1,
      cycle: false,
    });
  const [alter] = scripts(pg(20), pg(10), 'SEQUENCE', 'postgres');
  assert.equal(alter.sql, 'ALTER SEQUENCE "PROD"."B"\n  CACHE 20;');
});

test('SQLite add and drop scripts work on isolated in-memory databases', () => {
  const source = "CREATE TABLE A (id INTEGER, x TEXT DEFAULT 'a,b');";
  const target = 'CREATE TABLE B (id INTEGER, y REAL);';
  const [left, right] = scripts(source, target, 'TABLE', 'sqlite');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(source + target);
    db.exec(left.sql);
    db.exec(right.sql);
    const names = (table) =>
      db
        .prepare('PRAGMA table_info(' + table + ')')
        .all()
        .map((c) => c.name);
    assert.deepEqual(names('B'), ['id', 'x']);
    assert.deepEqual(names('A'), ['id', 'y']);
  } finally {
    db.close();
  }
});

test('ambiguous column case and unsupported changes require review', () => {
  const [quoted] = scripts(
    'CREATE TABLE A ("id" NUMBER)',
    'CREATE TABLE B ("ID" NUMBER)',
  );
  assert.equal(quoted.sql, '');
  assert.equal(quoted.partial, true);
  const [ordered] = scripts(
    'CREATE TABLE A (n NUMBER, added NUMBER, d DATE)',
    'CREATE TABLE B (n NUMBER, d DATE)',
  );
  assert.equal(ordered.orderDiff, true);
  assert.match(ordered.sql, /ADD \("ADDED" NUMBER\)/);
  const [check] = scripts(
    'CREATE TABLE A (x INT, CHECK (x>1))',
    'CREATE TABLE B (x INT, CHECK (x>0))',
  );
  assert.equal(check.sql, '');
  assert.equal(check.partial, true);
});

test('structure uses metadata and manual changes never drop the table', () => {
  const id = { name: 'id', type: 'NUMBER', nullable: true };
  const [left] = scripts(
    { columns: [id, { ...id, name: 'new', comment: "It's new" }] },
    { columns: [id] },
    'TABLE',
    'oracle',
    { mode: 'structure', includeComments: true },
  );
  assert.match(left.sql, /ADD \("new" NUMBER\)/);
  assert.match(left.sql, /"new" IS 'It''s new'/);
  const [manual] = scripts(
    'CREATE TABLE A (x int)',
    'CREATE TABLE B AS SELECT 1',
  );
  assert.equal(manual.sql, '');
  assert.ok(manual.partial);
  for (const type of ['VIEW', 'PACKAGE', 'TRIGGER', 'PROCEDURE', 'FUNCTION'])
    assert.equal(scripts('a', 'b', type), null);
});
