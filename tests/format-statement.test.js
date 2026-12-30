import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatStatement } from '../src/format-statement.js';

test('formatting preserves Oracle hints, literals and bind variables', () => {
  const sql =
    'select /*+ index(t idx) */ t.a,t.b from table1 t ' +
    "where t.b=:B1 and t.a=:1 and c=q'[a and b]'";
  const formatted = formatStatement(sql, 'oracle');
  assert.match(formatted, /\nfrom\n/);
  for (const token of ['/*+ index(t idx) */', ':B1', ':1', "q'[a and b]'"])
    assert.ok(formatted.includes(token));
});

test('statement preview uses PostgreSQL and SQLite dialects', () => {
  const pg = formatStatement('select a::text from t where b=$1', 'postgres');
  assert.match(pg, /a::text\nfrom\n/);
  assert.ok(pg.includes('$1'));
  const local = formatStatement('select a from t where id=?', 'sqlite');
  assert.match(local, /\nwhere\n/);
  assert.ok(local.includes('?'));
});
