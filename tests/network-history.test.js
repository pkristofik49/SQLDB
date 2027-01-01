import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDay, safeBody, safeHeaders } from '../client/network-history.js';

test('network headers mask credentials without modifying the request', () => {
  const headers = new Headers({
    'Content-Type': 'application/json',
    Authorization: 'Bearer hidden1',
    Cookie: 'hidden2',
    'Set-Cookie': 'hidden3',
    'X-Api-Key': 'hidden4',
    'X-Session-Id': 'hidden5',
    'X-CSRF-Token': 'hidden6',
    Location: '/login?token=hidden7',
    'X-Next': '/sessions/hidden8/query',
  });
  const saved = safeHeaders(headers);
  assert.doesNotMatch(JSON.stringify(saved), /hidden/);
  assert.equal(Object.fromEntries(saved)['content-type'], 'application/json');
  assert.equal(headers.get('Authorization'), 'Bearer hidden1');
  assert.equal(safeHeaders(undefined), undefined);
});

test('network history uses calendar dates in local time', () => {
  assert.equal(localDay(new Date(2026, 0, 1, 0, 0)), '2026-01-01');
  assert.equal(localDay(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
});

test('network payloads mask credentials before storage', () => {
  const data = {
    password: 'hidden1',
    newPassword: 'hidden2',
    sessionId: 'hidden3',
    auth: { token: 'hidden4' },
    url: 'https://me:hidden5@host.test/',
    sql: 'alter user test identified by hidden6',
    columns: [{ name: 'name' }, { name: 'PASSWORD' }],
    rows: [['visible', 'hidden7']],
  };
  const body = safeBody(data);
  assert.doesNotMatch(body, /hidden/);
  assert.match(body, /visible/);
  assert.equal(data.rows[0][1], 'hidden7');
});
