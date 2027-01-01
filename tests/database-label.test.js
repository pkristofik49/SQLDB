import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  databaseLabel,
  defaultDatabaseLabel,
} from '../shared/database-label.js';

test('database labels omit disabled or unassigned metadata', () => {
  const label = (...fields) =>
    databaseLabel(defaultDatabaseLabel, 'Orders', ...fields);
  assert.equal(label('ACC', 'LOCAL'), '(ACC) Orders (LOCAL)');
  assert.equal(label(false, 'LOCAL'), 'Orders (LOCAL)');
  assert.equal(label('DEV'), '(DEV) Orders');
  assert.equal(label(), 'Orders');
  const template = 'DATABASE_LOCATION / DATABASE_CATEGORY / DATABASE_NAME';
  assert.equal(databaseLabel(template, 'Orders', null, 'EU'), 'EU / Orders');
  assert.equal(databaseLabel(template, 'Orders'), 'Orders');
});

test('database labels accept repeated keywords and literal values', () => {
  const template = '[DATABASE_LOCATION] DATABASE_NAME · DATABASE_LOCATION';
  const name = 'DATABASE_CATEGORY ($&)';
  assert.equal(databaseLabel(template, name), name);
  assert.equal(
    databaseLabel(template, name, 'DEV', 'EU'),
    '[EU] DATABASE_CATEGORY ($&) · EU',
  );
});
