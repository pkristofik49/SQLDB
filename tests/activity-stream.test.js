import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.js';
import { seedDemo } from '../server/demo.js';
import { createSessions } from '../server/sessions.js';
import { createApp } from '../server/app.js';

test(
  'SSE delivers real internal SQL, then a live ' +
    'native query before it completes, and closes on ' +
    'cancellation',
  { timeout: 15000 },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), 'sqldb-stream-')),
      store = createStore(directory),
      sessions = createSessions();
    seedDemo(directory, store);
    const server = createApp(store, sessions, { serveStatic: false }).listen(
      0,
      '127.0.0.1',
    );
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`,
      controller = new AbortController();
    let pending;
    const request = (path, method = 'GET', body) =>
      fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    try {
      const connected = await (
        await request('/connections/demo-sqlite/connect', 'POST', {
          password: 'never-publish-this',
        })
      ).json();
      const id = connected.sessionId;
      await request(`/sessions/${id}/details`, 'POST', {
        schema: 'main',
        name: 'products',
        type: 'TABLE',
      });
      await request(`/sessions/${id}/details`, 'POST', {
        schema: 'main',
        name: 'customers',
        type: 'TABLE',
      });
      const response = await fetch(`${base}/sessions/${id}/activity`, {
        signal: controller.signal,
      });
      assert.match(response.headers.get('content-type'), /text\/event-stream/);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = '';
      async function event() {
        while (true) {
          const boundary = buffer.indexOf('\n\n');
          if (boundary >= 0) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const data = frame
              .split('\n')
              .find((line) => line.startsWith('data: '));
            if (data) return JSON.parse(data.slice(6));
            continue;
          }
          const chunk = await reader.read();
          if (chunk.done) throw new Error('Activity stream ended too early');
          buffer += decoder.decode(chunk.value, { stream: true });
        }
      }
      const initial = await event();
      assert.match(initial.last.sql, /pragma_table_xinfo/);
      assert.deepEqual(initial.last.binds, ['customers']);
      assert.equal(initial.last.source, 'internal');
      assert.ok(!JSON.stringify(initial).includes('never-publish-this'));
      const sql =
        'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n) ' +
        'SELECT sum(x) FROM n';
      let completed = false;
      pending = request(`/sessions/${id}/query`, 'POST', { sql }).then(
        (response) => {
          completed = true;
          return response;
        },
      );
      let running;
      do {
        running = await event();
      } while (running.current?.sql !== sql);
      assert.equal(running.current.state, 'running');
      assert.equal(running.current.source, 'user');
      assert.equal(completed, false);
      await request(`/sessions/${id}`, 'DELETE', {});
      let closed;
      do {
        closed = await event();
      } while (!closed.closed);
      assert.equal(closed.current, null);
      assert.equal(closed.last.sql, sql);
      assert.equal(closed.last.state, 'cancelled');
      assert.equal((await pending).status, 410);
      assert.equal((await request('/health')).status, 200);
      assert.equal((await request(`/sessions/${id}/activity`)).status, 410);
      const history = await (
        await request(`/sessions/${id}/activity/history`)
      ).json();
      assert.equal(history.closed, true);
      assert.equal(history.entries[0].sql, sql);
      assert.equal(history.entries[0].state, 'cancelled');
      assert.equal(
        history.entries.filter((entry) => entry.sql === sql).length,
        1,
      );
      assert.ok(
        history.entries.some((entry) =>
          entry.sql.includes('pragma_table_xinfo'),
        ),
      );
      assert.ok(history.entries.some((entry) => entry.phase === 'setup'));
      assert.ok(!JSON.stringify(history).includes('never-publish-this'));
      const groups = await (
        await request(`/sessions/${id}/activity/groups`)
      ).json();
      assert.equal(groups.closed, true);
      const group = groups.entries.find((entry) =>
        entry.sql.includes('pragma_table_xinfo'),
      );
      assert.equal(group.runCount, 2);
      const runsPath = `/sessions/${id}/activity/groups/${group.id}/runs`;
      const runs = await (await request(runsPath)).json();
      assert.deepEqual(
        runs.entries.map((entry) => entry.binds),
        [['customers'], ['products']],
      );
      assert.equal(runs.entries[0].sql, undefined);
      const filtered = await (
        await request(`${runsPath}?search=products`)
      ).json();
      assert.equal(filtered.entries.length, 1);
      assert.equal(filtered.entries[0].binds[0], 'products');
      assert.equal((await request(`${runsPath}?limit=0`)).status, 400);
      assert.equal(
        (await request(`/sessions/${id}/activity/groups/missing/runs`)).status,
        404,
      );
      assert.ok(!JSON.stringify(groups).includes('never-publish-this'));
      assert.equal(
        (await request(`/sessions/${id}/activity/history?limit=0`)).status,
        400,
      );
      assert.equal(
        (await request(`/sessions/${id}/activity/history?source=other`)).status,
        400,
      );
      assert.equal(
        (await request('/sessions/missing/activity/history')).status,
        410,
      );
    } finally {
      controller.abort();
      if (pending) await pending.catch(() => {});
      await sessions.shutdown();
      await new Promise((resolve) => server.close(resolve));
      store.close();
      assert.ok(directory.startsWith(join(tmpdir(), 'sqldb-stream-')));
      rmSync(directory, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
    }
  },
);
