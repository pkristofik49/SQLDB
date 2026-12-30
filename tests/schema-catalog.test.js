import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import pg from 'pg';
import { connectAdapter } from '../server/adapters.js';

test('Postgres catalogs bind owners and retain all rows', async (context) => {
  const calls = [];
  class Client extends EventEmitter {
    async connect() {}
    async end() {}
    query(query) {
      if (typeof query === 'string') return Promise.resolve({});
      calls.push({ text: query.text, values: query.values });
      const listing = query.text.includes('FROM pg_namespace');
      const rows = listing
        ? [['Report & Co']]
        : Array.from({ length: 10001 }, (_, index) => [
            query.values[0] || 'public',
            `T_${index}`,
            'TABLE',
          ]);
      queueMicrotask(() => {
        for (const row of rows) query.emit('row', row);
        query.emit('end', {
          fields: (listing ? ['schema'] : ['schema', 'name', 'type']).map(
            (name) => ({ name, dataTypeID: 25 }),
          ),
          rowCount: rows.length,
        });
      });
    }
  }
  context.mock.method(pg, 'Client', function () {
    return new Client();
  });
  const events = [];
  const adapter = await connectAdapter({ type: 'postgres' }, '', (event) =>
    events.push(event),
  );
  context.after(() => adapter.close());
  assert.deepEqual(await adapter.schemas(), ['Report & Co']);
  assert.ok(calls[0].text.includes('has_schema_privilege'));
  assert.ok(
    calls[0].text.includes('nspname IS DISTINCT FROM current_schema()'),
  );
  const current = await adapter.objects();
  assert.equal(current.length, 10001);
  assert.deepEqual(calls[1].values, [null]);
  const other = await adapter.objects('Report & Co');
  assert.equal(other.at(-1).schema, 'Report & Co');
  assert.deepEqual(calls[2].values, ['Report & Co']);
  assert.ok(!calls[2].text.includes('Report & Co'));
  assert.ok(calls[2].text.includes('schema=COALESCE($1, current_schema())'));
  await adapter.objects('Report & Co', 'TABLE');
  assert.deepEqual(calls[3].values, ['Report & Co', 'TABLE']);
  assert.ok(calls[3].text.includes('AND type=$2'));
  const preview = await adapter.execute('SELECT * FROM objects', 2);
  assert.equal(preview.rows.length, 2);
  assert.equal(events.at(-1).rowCount, 10001);
  assert.equal(events.at(-1).moreRows, undefined);
});
