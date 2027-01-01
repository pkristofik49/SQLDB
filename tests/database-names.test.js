import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cloneDatabaseName,
  databaseNameTaken,
} from '../shared/database-names.js';

test('database names ignore case and whitespace and reuse free numbers', () => {
  const items = ['Dev', 'Dev (1)', 'DEV (3)'].map((name) => ({ name }));
  assert.ok(databaseNameTaken(items, ' dev '));
  assert.ok(!databaseNameTaken(items, 'Dev', items[0]));
  assert.equal(cloneDatabaseName(items, 'Dev (1)'), 'Dev (2)');
  const long = 'a'.repeat(80);
  const first = cloneDatabaseName([], long);
  assert.equal(first.length, 80);
  assert.equal(
    cloneDatabaseName([{ name: first }], long),
    long.slice(4) + ' (2)',
  );
});
