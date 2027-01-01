import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  renameSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createStore, validateProfile } from '../server/store.js';
import { createApp } from '../server/app.js';

const profile = (id = '1') =>
  validateProfile(
    {
      name: 'Saved Oracle',
      type: 'oracle',
      host: 'localhost',
      port: 1521,
      database: 'service',
      username: 'reader',
    },
    id,
  );
const secret = '  Heslo-žluťoučký-🔑-"-\\-\n  ';

test(
  'credentials are opt-in, encrypted separately, ' +
    'reusable after restart and ' +
    'removable',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'sqldb-credentials-'));
    let store;
    try {
      store = createStore(dir);
      let saved = store.save({ ...profile(), password: secret });
      assert.equal(saved.hasSavedPassword, false);
      assert.equal(store.getPassword(saved.id), undefined);
      saved = store.save(profile(), { savePassword: true, password: secret });
      assert.equal(saved.hasSavedPassword, true);
      assert.equal(saved.password, undefined);
      assert.equal(store.getPassword(saved.id), secret);
      store.close();
      store = createStore(dir);
      assert.equal(store.getPassword(saved.id), secret);
      for (const file of readdirSync(dir).filter((name) =>
        name.startsWith('sqldb.sqlite'),
      ))
        assert.ok(!readFileSync(join(dir, file)).includes(Buffer.from(secret)));
      const raw = new DatabaseSync(join(dir, 'sqldb.sqlite'));
      try {
        const row = raw
          .prepare('SELECT profile FROM connections WHERE id=?')
          .get(saved.id);
        assert.ok(!row.profile.includes('password'));
        assert.ok(
          raw
            .prepare('SELECT encrypted FROM credentials WHERE connection_id=?')
            .get(saved.id).encrypted,
        );
      } finally {
        raw.close();
      }
      store.save({ ...profile(), name: 'Renamed' }, { savePassword: true });
      assert.equal(store.getPassword(saved.id), secret);
      store.save(profile(), { savePassword: true, password: 'replacement' });
      assert.equal(store.getPassword(saved.id), 'replacement');
      store.save(profile(), { savePassword: false });
      assert.equal(store.getPassword(saved.id), undefined);
      store.save(profile(), { savePassword: true, password: secret });
      store.remove(saved.id);
      assert.equal(store.getPassword(saved.id), undefined);
    } finally {
      store?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  'existing databases migrate without altering ' +
    'profiles and target changes never reuse a saved ' +
    'password',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'sqldb-credentials-'));
    let store;
    try {
      const db = new DatabaseSync(join(dir, 'sqldb.sqlite'));
      db.exec(
        'CREATE TABLE connections(id TEXT PRIMARY KEY,profile TEXT NOT NULL)',
      );
      db.prepare('INSERT INTO connections VALUES (?,?)').run(
        'profile',
        JSON.stringify(profile('profile')),
      );
      db.close();
      store = createStore(dir);
      assert.equal(store.get('1').name, 'Saved Oracle');
      assert.equal(store.get('1').hasSavedPassword, false);
      store.save(profile(), { savePassword: true, password: secret });
      assert.throws(
        () =>
          store.save(
            { ...profile(), host: 'another-host' },
            { savePassword: true },
          ),
        /heslo/,
      );
      assert.equal(store.get('1').host, 'localhost');
      store.save({ ...profile(), host: 'another-host' });
      assert.equal(store.getPassword('1'), undefined);
      assert.equal(store.get('1').databaseName, 'Saved Oracle (1)');
      store.save(profile(), { savePassword: true, password: secret });
      store.save(
        validateProfile(
          { name: 'Now SQLite', type: 'sqlite', filename: 'local.sqlite' },
          '1',
        ),
        { savePassword: true, password: secret },
      );
      assert.equal(store.get('1').hasSavedPassword, false);
    } finally {
      store?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  'a missing key reports an actionable error and ' +
    'never silently replaces the original ' +
    'key',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'sqldb-credentials-'));
    let store;
    try {
      store = createStore(dir);
      store.save(profile(), { savePassword: true, password: secret });
      renameSync(join(dir, 'credentials.key'), join(dir, 'original.key'));
      assert.throws(() => store.getPassword('1'), /credentials.key/);
      assert.throws(
        () =>
          store.save(profile('2'), {
            savePassword: true,
            password: 'new',
          }),
        /credentials.key/,
      );
      assert.equal(store.get('2'), null);
      renameSync(join(dir, 'original.key'), join(dir, 'credentials.key'));
      assert.equal(store.getPassword('1'), secret);
    } finally {
      store?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  'login keeps stored passwords private and saves only on success, ' +
    'while reveal checks origin and target',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sqldb-credentials-')),
      store = createStore(dir),
      attempts = [];
    let fail = false;
    const sessions = {
      closeProfile() {},
      async open(p, password) {
        attempts.push({ p, password });
        if (fail) throw new Error('Login failed');
        return 'test-session';
      },
      async close() {},
    };
    const server = createApp(store, sessions, { serveStatic: false }).listen(
      0,
      '127.0.0.1',
    );
    await new Promise((resolve) => server.once('listening', resolve));
    const request = async (path, method = 'GET', body) => {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api${path}`,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
      );
      return { status: response.status, data: await response.json() };
    };
    try {
      const created = await request('/connections', 'POST', {
          ...profile(),
          savePassword: true,
          password: secret,
        }),
        id = created.data.id;
      assert.equal(created.status, 201);
      assert.equal(created.data.hasSavedPassword, true);
      const { databaseId } = created.data;
      const reveal = `/databases/${databaseId}/users/${id}/reveal-password`;
      const denied = await request(reveal, 'POST', created.data);
      assert.equal(denied.status, 403);
      assert.equal(denied.data.password, undefined);
      const change = await request(
        '/connections/' + id + '/change-password',
        'POST',
        { target: created.data, useSavedPassword: true, newPassword: 'test' },
      );
      assert.equal(change.status, 403);
      const origin = `http://127.0.0.1:${server.address().port}`;
      const stale = await fetch(origin + '/api' + reveal, {
        method: 'POST',
        headers: {
          origin,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...created.data, username: 'other' }),
      });
      assert.equal(stale.status, 404);
      assert.equal((await stale.json()).password, undefined);
      let connected = await request(`/connections/${id}/connect`, 'POST', {});
      assert.equal(connected.status, 200);
      assert.equal(attempts.at(-1).password, secret);
      assert.ok(!JSON.stringify(connected.data).includes('encrypted'));
      assert.equal(connected.data.profile.password, undefined);
      await request(`/connections/${id}/connect`, 'POST', {
        password: 'one-use',
      });
      assert.equal(attempts.at(-1).password, 'one-use');
      assert.equal(store.getPassword(id), secret);
      fail = true;
      assert.equal(
        (
          await request(`/connections/${id}/connect`, 'POST', {
            password: 'bad',
            savePassword: true,
          })
        ).status,
        400,
      );
      assert.equal(store.getPassword(id), secret);
      fail = false;
      connected = await request(`/connections/${id}/connect`, 'POST', {
        password: 'new-secret',
        savePassword: true,
      });
      assert.equal(connected.data.profile.hasSavedPassword, true);
      assert.equal(store.getPassword(id), 'new-secret');
      await request(`/connections/${id}/connect`, 'POST', {
        password: 'session-only',
        savePassword: false,
      });
      assert.equal(store.getPassword(id), undefined);
      assert.equal(
        (
          await request(`/connections/${id}/connect`, 'POST', {
            savePassword: 'true',
          })
        ).status,
        400,
      );
      assert.equal(
        (await request(`/connections/${id}/connect`, 'POST', { password: 42 }))
          .status,
        400,
      );
      assert.equal(
        (
          await request(`/connections/${id}`, 'PUT', {
            ...profile(),
            savePassword: true,
          })
        ).status,
        400,
      );
      const listed = await request('/connections');
      assert.equal(listed.data[0].password, undefined);
      assert.equal(listed.data[0].encrypted, undefined);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
