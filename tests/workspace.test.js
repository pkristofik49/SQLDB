import { test } from 'node:test';
import assert from 'node:assert/strict';
import { worksheetName, validWorksheetName } from '../shared/worksheet-name.js';
import {
  connectionTarget,
  bindWorksheet,
  worksheetConnection,
  restoreWorksheets,
  saveWorksheets,
} from '../client/workspace.js';

const alpha = {
  id: 'a',
  name: 'Alpha',
  type: 'sqlite',
  filename: 'alpha.sqlite',
};
const beta = { id: 'b', name: 'Beta', type: 'sqlite', filename: 'beta.sqlite' };

test('worksheet names use the local clock, login and proxy schema', () => {
  const date = new Date(2026, 0, 9, 7, 8, 3);
  const profile = {
    databaseName: 'AHOLD - g5acccz',
    username: 'test',
    proxySchema: 'gcen_own',
  };
  const name = worksheetName(profile, 12, date);
  assert.equal(
    name,
    'AHOLD_-_g5acccz_test[gcen_own]_sqleditor_20260109_070803_12.sql',
  );
  assert.ok(validWorksheetName(name));
  assert.equal(
    worksheetName({ ...alpha, userLabel: 'Můj účet' }, 1, date),
    'Alpha_Můj_účet_sqleditor_20260109_070803_1.sql',
  );
  const long = worksheetName(
    {
      databaseName: 'CON.test: /..' + 'Č'.repeat(120),
      username: 'user 1@db',
    },
    8,
    date,
  );
  assert.ok(validWorksheetName(long));
  assert.ok(!long.includes(' '));
  assert.ok(!long.includes('/'));
  assert.ok(Buffer.byteLength(long) <= 200);
});

test('a worksheet resolves only its permanently assigned database', () => {
  const [tab] = restoreWorksheets(null, 'SELECT 1');
  const databases = new Map([
    ['a', { profile: alpha, sessionId: 'session-a' }],
    ['b', { profile: beta, sessionId: 'session-b' }],
  ]);
  assert.equal(worksheetConnection(tab, databases), null);
  bindWorksheet(tab, alpha);
  assert.equal(worksheetConnection(tab, databases).sessionId, 'session-a');
  assert.throws(() => bindWorksheet(tab, beta), /another database/);
  databases.get('a').sessionId = 'session-a-new';
  assert.equal(worksheetConnection(tab, databases).sessionId, 'session-a-new');
  databases.get('a').sessionId = '';
  assert.equal(worksheetConnection(tab, databases).sessionId, '');
});

test('changing a profile target cannot redirect an existing worksheet', () => {
  const [tab] = restoreWorksheets(null, 'SELECT 1');
  bindWorksheet(tab, alpha);
  const changed = { ...alpha, filename: 'another.sqlite' };
  assert.throws(() => bindWorksheet(tab, changed));
  assert.equal(
    worksheetConnection(
      tab,
      new Map([['a', { profile: changed, sessionId: 'wrong-database' }]]),
    ),
    null,
  );
  assert.equal(connectionTarget({ ...alpha, name: 'Renamed' }), tab.target);
});

test('only SQL tabs persist with their project and original target', () => {
  const [legacy] = restoreWorksheets([{ sql: 'SELECT 1' }], '');
  assert.equal(legacy.projectId, '');
  const doc = { ...legacy, projectId: 'billing' };
  bindWorksheet(doc, alpha);
  const detail = { object: { name: 'orders' }, details: { definition: 'DDL' } };
  const saved = saveWorksheets([legacy, detail, doc]);
  assert.equal(saved.length, 2);
  const restored = restoreWorksheets(saved, '');
  assert.equal(restored[1].projectId, 'billing');
  assert.equal(restored[1].target, connectionTarget(alpha));
  assert.equal(restored[1].sql, 'SELECT 1');
});

test('worksheet persistence keeps bindings but excludes runtime data', () => {
  const [tab] = restoreWorksheets(null, 'SELECT 1');
  assert.equal(tab.stopOnError, true);
  tab.stopOnError = false;
  tab.readOnly = true;
  tab.marks = { 1: { error: 'private error' } };
  tab.batchCursor = 8;
  bindWorksheet(tab, alpha);
  tab.result = { rows: [['private result']] };
  tab.execution = { sessionId: 'live-session', password: 'private password' };
  const saved = saveWorksheets([tab]),
    restored = restoreWorksheets(saved, '');
  assert.equal(restored[0].connectionId, 'a');
  assert.equal(restored[0].target, connectionTarget(alpha));
  assert.equal(restored[0].sql, 'SELECT 1');
  assert.equal(restored[0].execution, null);
  assert.equal(restored[0].result, null);
  assert.equal(restored[0].stopOnError, false);
  assert.equal(restored[0].readOnly, true);
  assert.deepEqual(restored[0].marks, {});
  assert.equal(restored[0].batchCursor, null);
  assert.ok(!JSON.stringify(saved).includes('private'));
  assert.ok(!JSON.stringify(saved).includes('live-session'));
  assert.equal(
    restoreWorksheets([{ sql: 'legacy draft' }], '')[0].connectionId,
    null,
  );
});
