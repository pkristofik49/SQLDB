import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultActivityBar,
  validActivityBar,
} from '../shared/activity-bar.js';

test('activity bar keeps each action once and validates hidden keys', () => {
  const { order } = defaultActivityBar;
  assert.ok(validActivityBar(defaultActivityBar));
  assert.ok(
    validActivityBar({
      order: ['separator-1', ...order, 'separator-2'],
      hidden: [...order, 'separator-2'],
    }),
  );
  for (const invalid of [
    null,
    {},
    { order: order.slice(1), hidden: [] },
    { order: [...order, order[0]], hidden: [] },
    { order: [...order, 'unknown'], hidden: [] },
    { order: [...order, 'separator-1', 'separator-1'], hidden: [] },
    { order, hidden: ['separator-1'] },
    { order, hidden: ['network', 'network'] },
  ])
    assert.equal(validActivityBar(invalid), false);
});
