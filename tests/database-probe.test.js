import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { probeDatabase } from '../server/database-probe.js';

const target = {
  name: 'Local',
  type: 'postgres',
  database: 'demo',
  host: '127.0.0.1',
  port: 5432,
};

test('availability tools receive only the target', async () => {
  const calls = [];
  const execute = async (command, args) => calls.push([command, args]);
  await probeDatabase({ ...target, password: 'unused' }, execute);
  await probeDatabase({ ...target, type: 'oracle', port: 1521 }, execute);
  assert.deepEqual(calls, [
    ['pg_isready', ['-h', target.host, '-p', '5432', '-t', '4']],
    ['tnsping', ['tcp://127.0.0.1:1521/demo', '1']],
  ]);
});

test('only missing tools allow a TCP fallback', async (t) => {
  const server = createServer((socket) => socket.end());
  server.listen(0, target.host);
  t.after(() => server.close());
  await once(server, 'listening');
  const db = { ...target, port: server.address().port };
  const fail = (code) => async () => {
    throw Object.assign(new Error(), { code });
  };
  await assert.rejects(probeDatabase(db, fail(1)), { status: 400 });
  assert.deepEqual(await probeDatabase(db, fail('ENOENT')), { method: 'tcp' });
});
