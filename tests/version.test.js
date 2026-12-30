import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatVersion, readVersion } from '../server/version.js';
import pkg from '../package.json' with { type: 'json' };

test('version pads the commit count and keeps seven revision digits', () => {
  const major = pkg.version.split('.')[0];
  const sha = '8c57372abcdef';
  assert.deepEqual(formatVersion(29, sha), {
    version: major + '.029',
    commit: '8c57372',
  });
  assert.equal(formatVersion(30, sha).version, major + '.030');
  assert.equal(formatVersion(1000, sha).version, major + '.1000');
});

test('missing Git metadata falls back to the package version', async () => {
  assert.deepEqual(await readVersion('missing-checkout-directory'), {
    version: pkg.version,
    commit: null,
  });
});
