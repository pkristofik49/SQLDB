import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActivityState } from '../server/query-activity.js';

const sql = 'SELECT * FROM objects WHERE owner=:1 AND name=:2';
function run(state, id, binds, source = 'internal') {
  const entry = {
    id,
    sql,
    binds,
    source,
    phase: 'execute',
    startedAt: Date.now(),
  };
  state.update({ ...entry, state: 'running' });
  state.update({ ...entry, state: 'success', duration: 7 });
}

test('one SQL group retains every bind set as a separate run', () => {
  const state = createActivityState();
  run(state, 'a', ['APP', 'TABLE_A']);
  run(state, 'b', ['APP', 'TABLE_B']);
  run(state, 'c', ['APP', 'TABLE_A'], 'user');
  const groups = state.groups();
  assert.equal(groups.entries.length, 1);
  assert.equal(groups.entries[0].runCount, 3);
  assert.deepEqual(groups.entries[0].sources, ['internal', 'user']);
  assert.equal(state.snapshot().count, 3);
  assert.equal(state.snapshot().groupCount, 1);
  const runs = state.runs(groups.entries[0].id);
  assert.equal(runs.entries.length, 3);
  assert.deepEqual(
    runs.entries.map((entry) => entry.binds[1]),
    ['TABLE_A', 'TABLE_B', 'TABLE_A'],
  );
  assert.ok(runs.entries.every((entry) => entry.duration === 7));
});

test('group search combines bind values and source per run', () => {
  const state = createActivityState();
  run(state, 'a', ['APP', 'older-value']);
  run(state, 'b', ['APP', 'newer-value'], 'user');
  const group = state.groups({ search: 'older-value' }).entries[0];
  assert.equal(group.runCount, 2);
  assert.equal(
    state.groups({
      search: 'older-value',
      source: 'user',
    }).entries.length,
    0,
  );
  assert.equal(
    state.runs(group.id, { search: 'older-value' }).entries[0].id,
    'a',
  );
  assert.equal(state.runs(group.id, { source: 'user' }).entries[0].id, 'b');
  assert.equal(state.runs('missing'), null);
});

test('run pagination retains older values when new runs arrive', () => {
  const state = createActivityState();
  for (let i = 1; i <= 750; i++) run(state, String(i), [i]);
  const group = state.groups().entries[0];
  const first = state.runs(group.id, { limit: 100 });
  assert.equal(first.entries.length, 100);
  assert.equal(first.nextBefore, 651);
  run(state, '751', [751]);
  const second = state.runs(group.id, { before: first.nextBefore, limit: 500 });
  assert.equal(second.entries[0].sequence, 650);
  const last = state.runs(group.id, { before: second.nextBefore, limit: 500 });
  assert.equal(last.entries.length, 150);
  assert.equal(last.entries.at(-1).binds[0], 1);
  assert.equal(last.nextBefore, null);
  assert.equal(state.groups().entries[0].runCount, 751);
});

test('group pagination is stable while existing SQL is repeated', () => {
  const state = createActivityState();
  for (let i = 1; i <= 120; i++) {
    state.update({
      id: String(i),
      sql: `SELECT ${i}`,
      state: 'success',
      source: 'user',
      phase: 'execute',
      startedAt: Date.now(),
    });
  }
  const first = state.groups({ limit: 100 });
  state.update({
    id: 'again',
    sql: 'SELECT 1',
    state: 'success',
    source: 'user',
    phase: 'execute',
    startedAt: Date.now(),
  });
  const last = state.groups({ before: first.nextBefore });
  assert.equal(last.entries.length, 20);
  assert.equal(last.entries.at(-1).sql, 'SELECT 1');
  assert.equal(last.entries.at(-1).runCount, 2);
  assert.equal(last.nextBefore, null);
  const reopened = state.groups({ limit: 100 });
  assert.equal(reopened.entries.length, 100);
  assert.equal(reopened.nextBefore, first.nextBefore);
  assert.deepEqual(reopened.focusGroup, last.entries.at(-1));
  assert.equal(state.groups({ source: 'user' }).focusGroup, undefined);
  assert.equal(state.groups({ search: 'SELECT' }).focusGroup, undefined);
  assert.equal(last.focusGroup, undefined);
});

test('live updates deduplicate runs and publish cancellations', () => {
  const state = createActivityState(),
    events = [];
  state.subscribe((event) => events.push(event));
  run(state, 'old', [1]);
  state.update({
    id: 'running',
    sql,
    binds: [2],
    state: 'running',
    source: 'internal',
    phase: 'execute',
    startedAt: Date.now(),
  });
  assert.equal(events.at(-1).group.runCount, 2);
  assert.equal(events.at(-1).group.state, 'running');
  state.close();
  assert.equal(events.at(-1).closed, true);
  const cancel = events.find((event) => event.entry?.state === 'cancelled');
  assert.equal(cancel.group.state, 'cancelled');
  assert.equal(state.runs(cancel.group.id).entries[0].state, 'cancelled');
  assert.equal(state.runs(cancel.group.id).count, 2);
});
