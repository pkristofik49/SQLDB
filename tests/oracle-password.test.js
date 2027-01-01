import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeOraclePassword } from '../server/oracle/password.js';
import { connectOracle, expiryWarning } from '../server/oracle/connection.js';

const user = {
  id: '1',
  credentialId: '1',
  type: 'oracle',
  host: 'db.test',
  port: 1521,
  database: 'service',
  username: 'OWNER',
  hasSavedPassword: true,
};
const proxy = { ...user, id: '2', parentUserId: '1', proxySchema: 'REPORTS' };
const input = {
  target: proxy,
  password: 'old-value',
  newPassword: 'new-value',
};
const get = (id) => (id === '2' ? proxy : user);

test('only Oracle password warnings trigger a reminder', () => {
  assert.equal(
    expiryWarning({ errorNum: 28002, message: 'expires' }),
    'expires',
  );
  assert.equal(expiryWarning({ code: 'ORA-28011' }), 'ORA-28011');
  assert.equal(
    expiryWarning({ message: 'ORA-28002: soon' }),
    'ORA-28002: soon',
  );
  assert.equal(expiryWarning({ code: 'ORA-28001' }), undefined);
  assert.equal(expiryWarning(), undefined);
});

test('change updates proxy owner and saved credentials', async () => {
  const calls = [];
  const store = { get, saveCredentials: (...args) => calls.push(args) };
  const sessions = {
    async open(profile, password, next) {
      assert.equal(profile, user);
      await connectOracle(
        profile,
        password,
        {
          getConnection(options) {
            assert.equal(options.user, 'OWNER');
            assert.equal(options.password, input.password);
            assert.equal(options.newPassword, input.newPassword);
          },
        },
        next,
      );
      return 'temporary';
    },
    close: (id) => calls.push(id),
    updatePassword: (...args) => calls.push(args),
  };
  const result = await changeOraclePassword(store, sessions, '2', input);
  assert.deepEqual(result, { changed: true });
  assert.deepEqual(calls, [
    'temporary',
    [user, input.newPassword],
    ['1', { savePassword: true, password: input.newPassword }],
  ]);
});

test('a change cannot redirect a login or expose driver secrets', async () => {
  let attempts = 0;
  const sessions = {
    open() {
      attempts++;
      throw new Error('ORA-01017: old-value new-value');
    },
  };
  const change = (body) => changeOraclePassword({ get }, sessions, '2', body);
  await assert.rejects(
    change({ ...input, target: { ...proxy, host: 'elsewhere' } }),
  );
  await assert.rejects(change({ ...input, newPassword: '' }));
  assert.equal(attempts, 0);
  await assert.rejects(change(input), (error) => {
    assert.match(error.message, /ORA-01017/);
    assert.doesNotMatch(error.message, /old-value|new-value/);
    return true;
  });
  assert.equal(attempts, 1);
});

test('saved passwords are resolved for the matching proxy owner', async () => {
  const saved = { target: proxy, useSavedPassword: true, newPassword: 'new' };
  const store = {
    get,
    getPassword(id) {
      assert.equal(id, user.id);
      return 'stored';
    },
    saveCredentials() {},
  };
  const calls = [];
  const sessions = {
    open: (...args) => {
      calls.push(args);
      return 'temp';
    },
    close() {},
    updatePassword() {},
  };
  const run = (body) => changeOraclePassword(store, sessions, proxy.id, body);
  assert.deepEqual(await run(saved), { changed: true });
  await assert.rejects(run({ ...saved, password: 'conflict' }));
  await assert.rejects(run({ ...saved, newPassword: 'stored' }));
  await assert.rejects(run({ ...saved, target: { ...proxy, host: 'other' } }));
  store.get = (id) => ({ ...get(id), hasSavedPassword: false });
  await assert.rejects(run(saved));
  assert.deepEqual(calls, [[user, 'stored', 'new']]);
});

test('unsaved passwords remain unsaved after a change', async () => {
  const store = { get: (id) => ({ ...get(id), hasSavedPassword: false }) };
  const sessions = { open: () => 1, close() {}, updatePassword() {} };
  const run = () => changeOraclePassword(store, sessions, '2', input);
  assert.deepEqual(await run(), { changed: true });
  store.get = get;
  assert.deepEqual(await run(), { changed: true, storageFailed: true });
});
