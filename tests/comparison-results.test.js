import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextRows, paintDifferences } from '../client/diff-display.js';
import { selectedScope, groupResults } from '../client/comparison-results.js';
import { comparisonPreferences, matchObjects } from '../client/comparison.js';

test('compact context includes exactly three lines and unites overlaps', () => {
  const rows = Array.from({ length: 31 }, (_, i) => [
    i,
    i,
    [5, 6, 12, 25].includes(i),
  ]);
  const compact = contextRows(rows, true);
  assert.deepEqual(
    compact.filter((x) => x.skip).map((x) => x.skip),
    [2, 6, 2],
  );
  assert.deepEqual(
    compact.filter((x) => x.pair).map((x) => x.index),
    [
      2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 22, 23, 24, 25, 26, 27,
      28,
    ],
  );
  assert.equal(contextRows(rows, false).length, 31);
});

test('intraline diff keeps syntax, quotes and Unicode intact', () => {
  const config = { ignoreSchema: true, ignoreCase: true, ignoreSpace: true };
  const sides = [
    ["select A.msg, '<🐦>42' from dual", 'A'],
    ["SELECT B.msg, '<🐸>43' FROM dual", 'B'],
  ].map(([text, schema]) => ({
    args: [text, 'oracle', schema, config, 'PACKAGE'],
  }));
  paintDifferences(sides, [[0, 0, true]]);
  const [a, b] = sides.map((side) => side.html[0]);
  assert.match(a, /&lt;<mark>🐦<\/mark>&gt;4<mark>2<\/mark>/);
  assert.match(b, /&lt;<mark>🐸<\/mark>&gt;4<mark>3<\/mark>/);
  assert.match(a, /syntax-keyword/);
  assert.equal(a.match(/<mark>/g).length, 2);
});

test('merged package handles missing body and the single object mode', () => {
  const settings = {
    ...comparisonPreferences('oracle', { mergePackages: true }),
    engine: 'oracle',
    types: ['PACKAGE BODY'],
  };
  const part = (type, name = 'P') => ({ type, name });
  const a = [part('PACKAGE BODY'), part('PACKAGE')];
  const b = [part('PACKAGE')];
  const [row] = matchObjects(a, b, settings);
  assert.equal(row.type, 'PACKAGE');
  assert.equal(row.mergedPackage, true);
  assert.ok(row.source.parts.PACKAGE);
  assert.ok(row.source.parts['PACKAGE BODY']);
  assert.equal(row.target.parts['PACKAGE BODY'], undefined);
  const single = matchObjects(a, [part('PACKAGE', 'Q')], {
    ...settings,
    single: true,
    type: 'PACKAGE',
    source: { name: 'P' },
    target: { name: 'Q' },
  });
  assert.equal(single.length, 1);
  assert.equal(single[0].target.name, 'Q');
  assert.equal(single[0].source.parts['PACKAGE BODY'].name, 'P');
  const separate = matchObjects(a, b, {
    ...settings,
    types: ['PACKAGE', 'PACKAGE BODY'],
    mergePackages: false,
  });
  assert.equal(separate.length, 2);
  assert.ok(!separate[1].target);
});

test('partial retries keep old rows and detect newly available objects', () => {
  const row = { type: 'TABLE', source: { name: 'P' } };
  const old = { type: 'VIEW', source: { name: 'P' } };
  const scope = selectedScope([row, old], new Set([row]));
  const updated = {
    type: 'TABLE',
    source: { name: 'P' },
    target: { name: 'P' },
  };
  assert.deepEqual(scope.candidates([old, updated]), [updated]);
  const index = (name) => ({
    type: 'INDEX',
    systemIndex: true,
    source: { name },
  });
  const first = index('SYS_C1');
  const other = index('SYS_C2');
  const keys = selectedScope([first, other], new Set([first]));
  assert.deepEqual(keys.candidates([first, other]), [
    { type: 'INDEX', source: { name: 'SYS_C1' } },
  ]);
});

test('group counts cover all pages and collapsing releases page space', () => {
  const rows = Array.from({ length: 400 }, (_, i) => ({
    type: i < 300 ? 'TABLE' : 'VIEW',
    status: i < 200 ? 'equal' : 'different',
  }));
  const first = groupResults(rows, 'type', new Set(), 200);
  assert.equal(first.visible[0].rows.length, 300);
  assert.equal(first.more, true);
  const next = groupResults(rows, 'type', new Set([first.ids[0]]), 200);
  assert.equal(next.visible.length, 102);
  assert.equal(next.more, false);
  assert.equal(groupResults(rows, 'statusType', new Set(), 200).ids.length, 5);
  assert.equal(groupResults(rows, 'status', new Set(), 200).ids.length, 2);
});

test('two levels group independently in either order across pages', () => {
  const rows = ['different', 'equal'].flatMap((status) =>
    ['TABLE', 'VIEW'].map((type) => ({ type, status })),
  );
  for (const mode of ['statusType', 'typeStatus']) {
    const closed = new Set();
    const read = (limit = 10) => groupResults(rows, mode, closed, limit);
    const first = read();
    const [parent, child] = first.visible;
    assert.equal(parent.field, mode === 'typeStatus' ? 'type' : 'status');
    assert.notEqual(parent.field, child.field);
    assert.equal(parent.rows.length, 2);
    assert.deepEqual(child.rows, [rows[0]]);
    assert.equal(new Set(first.ids).size, 6);
    assert.deepEqual(
      first.visible.map((n) => n.depth),
      [0, 1, 2, 1, 2, 0, 1, 2, 1, 2],
    );
    closed.add(child.id);
    assert.equal(read().visible.filter((n) => n.row).length, 3);
    assert.equal(read(1).visible.at(-1).row, parent.rows[1]);
    closed.add(parent.id);
    assert.equal(read().visible.filter((n) => n.row).length, 2);
    closed.delete(parent.id);
    assert.equal(read().visible.filter((n) => n.row).length, 3);
    for (const id of first.ids) closed.add(id);
    assert.equal(read().allClosed, true);
    assert.equal(read().visible.length, 2);
  }
});
