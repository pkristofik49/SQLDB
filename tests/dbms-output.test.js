import { test } from 'node:test';
import assert from 'node:assert/strict';
import oracledb from 'oracledb';
import { withServerOutput } from '../server/oracle/dbms-output.js';
import { createQueryObserver } from '../server/query-activity.js';
import { emptyOutput, appendOutput } from '../shared/oracle/dbms-output.js';
import {
  createWorksheet,
  restoreWorksheets,
  saveWorksheets,
} from '../client/workspace.js';

function fakeOracle(lines) {
  const calls = [];
  const activity = createQueryObserver((evt) => {
    if (evt.state === 'running') calls.push(evt);
  });
  const db = {
    async execute(sql, binds, options) {
      assert.equal(options.autoCommit, false);
      if (!sql.includes('GET_LINES')) return {};
      assert.equal(binds.lines.dir, oracledb.BIND_OUT);
      assert.equal(binds.lines.maxSize, 32767);
      assert.equal(binds.numlines.dir, oracledb.BIND_INOUT);
      assert.equal(binds.lines.maxArraySize, binds.numlines.val);
      if (lines instanceof Error) throw lines;
      const batch = lines.splice(0, binds.numlines.val);
      return { outBinds: { lines: batch, numlines: batch.length } };
    },
  };
  return {
    calls,
    run: (fn, options) => withServerOutput(db, activity, fn, options),
  };
}

test('output batches and limits apply across calls', async () => {
  const { calls, run } = fakeOracle(['aa', '', 'bb', 'cc', 'dd']);
  const options = { outputBatch: 2, outputRows: 3, outputLength: 0 };
  const { dbmsOutput } = await run(async () => ({}), options);
  assert.deepEqual(dbmsOutput.lines, ['aa', '', 'bb']);
  assert.equal(dbmsOutput.truncated, true);
  assert.equal(calls.filter((c) => c.sql.includes('GET_LINES')).length, 2);

  const combined = emptyOutput();
  const chars = { outputRows: 0, outputLength: 4 };
  appendOutput(combined, { lines: ['aa', ''] }, chars);
  appendOutput(combined, { lines: ['bb', 'cc'] }, chars);
  assert.deepEqual(combined.lines, ['aa', '', 'bb']);
  assert.equal(combined.truncated, true);
});

test('zero limits allow output beyond both defaults', async () => {
  const lines = Array(20001).fill('a'.repeat(101));
  const { run } = fakeOracle(lines);
  const result = await run(async () => ({}), {
    outputRows: 0,
    outputLength: 0,
  });
  assert.equal(result.dbmsOutput.lines.length, 20001);
  assert.equal(result.dbmsOutput.truncated, false);
});

test('DBMS_OUTPUT batches lines and preserves blanks', async () => {
  const lines = Array.from({ length: 200 }, (_, i) => '  zpráva ' + i);
  lines[3] = null;
  const { calls, run } = fakeOracle([...lines]);
  const result = await run(async () => {
    assert.match(calls[0].sql, /ENABLE\(NULL\)/);
    return { rowCount: 5 };
  });
  assert.equal(result.rowCount, 5);
  assert.deepEqual(
    result.dbmsOutput.lines,
    lines.map((s) => s ?? ''),
  );
  assert.equal(calls.filter((c) => c.sql.includes('GET_LINES')).length, 3);
  assert.ok(calls.every((c) => c.source === 'internal'));
  assert.match(calls.at(-1).sql, /DISABLE; END;$/);
});

test('output survives a PL/SQL error without masking it', async () => {
  const failure = new Error('ORA-20001: example');
  const { calls, run } = fakeOracle(['before error']);
  await assert.rejects(
    run(async () => {
      throw failure;
    }),
    (err) => {
      assert.equal(err, failure);
      assert.deepEqual(err.dbmsOutput.lines, ['before error']);
      return true;
    },
  );
  assert.match(calls.at(-1).sql, /DISABLE; END;$/);
});

test('a fetch failure preserves a successful write', async () => {
  const { calls, run } = fakeOracle(new Error('fetch failed'));
  const result = await run(async () => ({ rowCount: 1 }));
  assert.equal(result.rowCount, 1);
  assert.equal(result.dbmsOutput.error, 'fetch failed');
  assert.match(calls.at(-1).sql, /DISABLE; END;$/);
});

test('batch output is bounded and not part of the saved worksheet', () => {
  const output = emptyOutput();
  const line = 'A'.repeat(10000);
  appendOutput(output, { lines: Array(200).fill(line) });
  appendOutput(output, { lines: ['B'] });
  assert.equal(output.truncated, true);
  assert.equal(output.lines.length, 200);
  const doc = createWorksheet(1, 'SELECT 42 FROM dual');
  Object.assign(doc, {
    databaseType: 'oracle',
    serverOutput: true,
    dbmsOutput: output,
  });
  const saved = saveWorksheets([doc]);
  assert.ok(!('dbmsOutput' in saved[0]));
  const [restored] = restoreWorksheets(saved, '');
  assert.equal(restored.serverOutput, true);
  assert.deepEqual(restored.dbmsOutput, emptyOutput());
});
