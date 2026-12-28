import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  createQueryObserver,
  createActivityState,
} from '../server/query-activity.js';
import { connectAdapter } from '../server/adapters.js';

test(
  'session retains every execution without a cap ' +
    'and paginates consistently while new SQL ' +
    'arrives',
  () => {
    const state = createActivityState();
    for (let i = 1; i <= 750; i++) {
      const entry = {
        id: String(i),
        sql: 'SELECT repeated',
        binds: [i],
        phase: i % 2 ? 'execute' : 'setup',
        source: i % 2 ? 'user' : 'internal',
        startedAt: Date.now(),
      };
      state.update({ ...entry, state: 'running' });
      state.update({ ...entry, state: 'success' });
    }
    assert.equal(state.snapshot().count, 750);
    assert.equal(state.snapshot().revision, 1500);
    const first = state.history({ limit: 100 });
    assert.equal(first.entries.length, 100);
    assert.equal(first.nextBefore, 651);
    state.update({
      id: '751',
      sql: 'SELECT newest',
      state: 'running',
      source: 'user',
      phase: 'execute',
      startedAt: Date.now(),
    });
    const second = state.history({ before: first.nextBefore, limit: 500 });
    assert.equal(second.entries[0].sequence, 650);
    assert.equal(second.entries.at(-1).sequence, 151);
    const third = state.history({ before: second.nextBefore, limit: 500 });
    assert.equal(third.entries.length, 150);
    assert.equal(third.nextBefore, null);
    assert.equal(
      state.history({ search: '[500]', source: 'internal' }).entries[0].id,
      '500',
    );
    assert.equal(
      state.history({ search: '[500]', source: 'user' }).entries.length,
      0,
    );
    state.close();
    assert.equal(state.history().entries[0].state, 'cancelled');
    assert.equal(state.snapshot().count, 751);
  },
);

test(
  'SQL activity is published before execution and ' +
    'includes exact text and bound ' +
    'values',
  async () => {
    const events = [],
      observer = createQueryObserver((event) => events.push(event));
    let finish;
    const binds = ['CUSTOMERS', 2000];
    const pending = observer.run(
      'SELECT * FROM objects WHERE name=:1',
      binds,
      () => new Promise((resolve) => (finish = resolve)),
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].state, 'running');
    assert.equal(events[0].sql, 'SELECT * FROM objects WHERE name=:1');
    assert.equal(events[0].source, 'internal');
    binds[0] = 'changed';
    assert.deepEqual(events[0].binds, ['CUSTOMERS', 2000]);
    finish(42);
    assert.equal(await pending, 42);
    assert.equal(events[1].state, 'success');
    assert.equal(events[1].id, events[0].id);
  },
);

test(
  'observer reports failures and broken monitoring ' +
    'cannot change a SQL ' +
    'result',
  async () => {
    const events = [],
      error = new Error('SQL failed');
    await assert.rejects(
      createQueryObserver((event) => events.push(event)).run(
        'SELECT missing',
        [],
        () => {
          throw error;
        },
        { source: 'user' },
      ),
      (value) => value === error,
    );
    assert.equal(events[1].state, 'error');
    assert.equal(events[1].source, 'user');
    assert.equal(events[1].error, 'SQL failed');
    assert.equal(
      await createQueryObserver(() => {
        throw new Error('Disconnected UI');
      }).run('SELECT 1', [], () => 1),
      1,
    );
  },
);

test(
  'activity shows internal transaction commands ' +
    'live and keeps the last meaningful ' +
    'statement',
  () => {
    const state = createActivityState();
    const sql = {
      id: 'sql',
      sql: 'SELECT * FROM tables',
      phase: 'execute',
      source: 'internal',
      startedAt: Date.now(),
    };
    state.update({ ...sql, state: 'running' });
    assert.equal(state.snapshot().current.sql, sql.sql);
    state.update({ ...sql, state: 'success' });
    const rollback = {
      id: 'rollback',
      sql: 'ROLLBACK',
      phase: 'transaction',
      source: 'internal',
      startedAt: Date.now(),
    };
    state.update({ ...rollback, state: 'running' });
    assert.equal(state.snapshot().current.sql, 'ROLLBACK');
    state.update({ ...rollback, state: 'success' });
    assert.equal(state.snapshot().current, null);
    assert.equal(state.snapshot().last.sql, sql.sql);
  },
);

test(
  'subscribers get current snapshots, unsubscribe ' +
    'cleanly and close cancels a running ' +
    'query',
  () => {
    const state = createActivityState(),
      snapshots = [];
    const unsubscribe = state.subscribe((snapshot) => snapshots.push(snapshot));
    assert.equal(snapshots[0].current, null);
    state.update({
      id: 'sql',
      sql: 'SELECT 1',
      state: 'running',
      phase: 'execute',
      startedAt: Date.now(),
    });
    state.close();
    assert.equal(snapshots.at(-1).closed, true);
    assert.equal(snapshots.at(-1).last.state, 'cancelled');
    assert.equal(snapshots.at(-1).current, null);
    const count = snapshots.length;
    unsubscribe();
    state.update({ id: 'later', state: 'running' });
    assert.equal(snapshots.length, count);
  },
);

test(
  'real adapter reports metadata SQL and setup ' +
    'separately from user ' +
    'queries',
  async () => {
    const directory = mkdtempSync(join(tmpdir(), 'sqldb-activity-')),
      filename = join(directory, 'db.sqlite');
    const db = new DatabaseSync(filename);
    db.exec('CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT);');
    db.close();
    const events = [];
    let adapter;
    try {
      adapter = await connectAdapter(
        { type: 'sqlite', filename, readOnly: true },
        'connection-password-canary',
        (event) => events.push(event),
      );
      await adapter.objects();
      assert.ok(
        events.some(
          (event) =>
            event.sql.includes('sqlite_schema') && event.source === 'internal',
        ),
      );
      assert.ok(
        events.some(
          (event) =>
            event.sql === 'PRAGMA query_only=ON' && event.phase === 'setup',
        ),
      );
      await adapter.details({
        schema: 'main',
        name: 'customers',
        type: 'TABLE',
      });
      assert.ok(
        events.some(
          (event) =>
            event.sql.includes('pragma_table_xinfo') &&
            event.binds[0] === 'customers' &&
            event.source === 'internal',
        ),
      );
      await adapter.execute('SELECT * FROM customers;');
      assert.equal(events.at(-1).sql, 'SELECT * FROM customers;');
      assert.equal(events.at(-1).source, 'user');
      assert.ok(!JSON.stringify(events).includes('connection-password-canary'));
    } finally {
      if (adapter) await adapter.close();
      assert.ok(directory.startsWith(join(tmpdir(), 'sqldb-activity-')));
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
