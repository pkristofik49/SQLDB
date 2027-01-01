import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatStatement } from '../client/format-statement.js';

test('Oracle jobs keep compact declarations and complete time zones', () => {
  const expected = [
    'DECLARE',
    '  job BINARY_INTEGER := :job;',
    '  next_date TIMESTAMP WITH TIME ZONE := :mydate;',
    '  broken BOOLEAN := FALSE;',
    '  job_start TIMESTAMP(6) WITH LOCAL TIME ZONE := :start_date;',
    'BEGIN',
    '  IF NOT broken THEN',
    '    run_job(job);',
    '  END IF;',
    'END;',
  ].join('\n');
  const compact = expected.replace(/\s+/g, ' ');
  assert.equal(formatStatement(compact, 'oracle'), expected);
  assert.equal(formatStatement(expected, 'oracle'), expected);
  const sql = 'SELECT CAST(x AS TIMESTAMP WITH TIME ZONE) FROM t';
  assert.match(formatStatement(sql, 'oracle'), /TIMESTAMP WITH TIME ZONE/);
});

test('PL/SQL layout preserves quoted content, comments and binds', () => {
  const literal = "q'[a;\n\nEND; BEGIN]'";
  const sql =
    'DECLARE x t.col%TYPE := ' +
    literal +
    '; -- END;\nBEGIN FOR i IN 1..10 LOOP p(:x, i); END LOOP; END;';
  const formatted = formatStatement(sql, 'oracle');
  assert.ok(formatted.includes(literal));
  assert.ok(formatted.includes('t.col%TYPE'));
  assert.ok(formatted.includes('-- END;\nBEGIN'));
  assert.ok(formatted.includes('FOR i IN 1..10 LOOP\n    p(:x, i);'));
});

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
