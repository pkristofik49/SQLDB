import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  runObjectAction,
  saveBackup,
} from '../server/oracle/object-actions.js';

const spec = { type: 'PACKAGE', schema: 'APP', name: 'P' };
const body = { ...spec, type: 'PACKAGE BODY' };
const view = { ...spec, type: 'VIEW', name: 'A"B' };
const drop = { action: 'drop', confirmed: true, objects: [spec, body, view] };
function fixture() {
  const commands = [];
  const db = {
    commands,
    profile: { type: 'oracle', readOnly: false },
    inTransaction: () => false,
    records: async (_, binds) =>
      binds.slice(2).map((object_type) => ({
        object_type,
        object_id: 17,
        status: 'VALID',
      })),
    execute: async (sql) => commands.push(sql),
    definition: async (o) => 'CREATE ' + o.type + ' ' + o.name + ';',
    save: async () => 'backup/test.sql',
  };
  return db;
}

test('verify the entire export before the first DROP', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'sqldb-ddl-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const db = fixture();
  let path;
  db.save = async (definitions) =>
    (path = await saveBackup(definitions, folder));
  const expected =
    'CREATE PACKAGE_SPEC P;\n\nCREATE PACKAGE BODY P;\n\n' +
    'CREATE VIEW A"B;\n';
  db.execute = async (sql) => {
    assert.equal(await readFile(path, 'utf8'), expected);
    db.commands.push(sql);
  };
  const result = await runObjectAction(db, drop);
  assert.equal(result.backup, path);
  assert.deepEqual(db.commands, [
    'DROP PACKAGE "APP"."P"',
    'DROP VIEW "APP"."A""B"',
  ]);
});

test('missing DDL or a failed write blocks all drops', async () => {
  for (const overrides of [
    { definition: (o) => (o.name === 'P' ? 'CREATE PACKAGE P;' : '') },
    {
      save: () => {
        throw new Error('disk full');
      },
    },
    { inTransaction: () => true },
    { profile: { type: 'oracle', readOnly: true } },
  ]) {
    const db = Object.assign(fixture(), overrides);
    await assert.rejects(runObjectAction(db, drop));
    assert.deepEqual(db.commands, []);
  }
});

test('reject unconfirmed or unsupported requests', async () => {
  const db = fixture();
  for (const request of [
    { ...drop, confirmed: false },
    { ...drop, objects: [{ ...view, type: 'VIEW X' }] },
    { ...drop, objects: [{ ...view, type: 'DATABASE LINK' }] },
    { ...drop, objects: [{ ...view, type: 'RECYCLE BIN' }] },
  ])
    await assert.rejects(runObjectAction(db, request));
  assert.deepEqual(db.commands, []);
});

test('changed identity stops the batch and preserves backup path', async () => {
  const db = fixture();
  const records = db.records;
  let saved = false;
  db.records = (...args) =>
    saved ? [{ object_type: 'PACKAGE', object_id: 18 }] : records(...args);
  db.save = () => {
    saved = true;
    return 'backup/test.sql';
  };
  const result = await runObjectAction(db, drop);
  assert.equal(result.backup, 'backup/test.sql');
  assert.ok(result.results[0].error);
  assert.deepEqual(db.commands, []);
});

test('drop stops on failure and reports each attempted object', async () => {
  const db = fixture();
  db.execute = (sql) => {
    db.commands.push(sql);
    if (sql.startsWith('DROP VIEW')) throw new Error('in use');
  };
  const result = await runObjectAction(db, {
    ...drop,
    objects: [...drop.objects, { ...view, name: 'LAST' }],
  });
  assert.equal(result.backup, 'backup/test.sql');
  assert.equal(result.results.length, 2);
  assert.equal(result.results[1].error, 'in use');
  assert.equal(db.commands.length, 2);
});

test('compile package parts or a whole package and flag errors', async () => {
  const db = fixture();
  const request = { action: 'compile', objects: [spec, body, view] };
  await runObjectAction(db, request);
  db.records = (_, binds) =>
    binds.slice(2).map((object_type) => ({
      object_type,
      status: object_type === 'PACKAGE BODY' ? 'INVALID' : 'VALID',
    }));
  const result = await runObjectAction(db, {
    ...request,
    separatePackages: false,
  });
  assert.ok(result.results[0].error);
  assert.equal(result.results[1].error, undefined);
  assert.deepEqual(db.commands, [
    'ALTER PACKAGE "APP"."P" COMPILE SPECIFICATION',
    'ALTER PACKAGE "APP"."P" COMPILE BODY',
    'ALTER VIEW "APP"."A""B" COMPILE',
    'ALTER PACKAGE "APP"."P" COMPILE',
    'ALTER VIEW "APP"."A""B" COMPILE',
  ]);
});
