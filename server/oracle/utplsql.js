import { limits } from '../../shared/runtime-limits.js';
import oracledb from 'oracledb';
import { translate } from '../../shared/i18n.js';

export const testTimeout = limits.testMinutes * 60000;

const listSql = [
  'SELECT object_name AS suite, item_name AS test_name,',
  '       item_description AS description, disabled_flag AS disabled',
  'FROM TABLE(ut_runner.get_suites_info(:1, NULL))',
  "WHERE item_type = 'UT_TEST'",
  'ORDER BY object_name, path',
].join('\n');

const sourceSql = [
  'SELECT line, text FROM all_source',
  'WHERE owner = :1 AND name = :2 AND type = :3 ORDER BY line',
].join('\n');

function runnerSql(coverage) {
  const sonar = 'ut_coverage_sonar_reporter';
  return [
    'DECLARE',
    '  j ut_junit_reporter := ut_junit_reporter();',
    ...(coverage ? ['  c ' + sonar + ' := ' + sonar + '();'] : []),
    'BEGIN',
    '  ut_runner.run(',
    '    a_paths => ut_varchar2_list(:test_path),',
    '    a_reporters => ut_reporters(' + (coverage ? 'j, c' : 'j') + '),',
    ...(coverage
      ? ['    a_coverage_schemes => ut_varchar2_list(:owner),']
      : []),
    '    a_fail_on_errors => false',
    '  );',
    '  :junit := j.get_lines_cursor();',
    ...(coverage ? ['  :coverage := c.get_lines_cursor();'] : []),
    'END;',
  ].join('\n');
}

async function readReport(cursor) {
  const lines = [];
  let size = 0;
  while (true) {
    const rows = await cursor.getRows(500);
    for (const [value] of rows) {
      if (value == null) continue;
      let text = value;
      if (typeof value !== 'string') {
        try {
          text = await value.getData();
        } finally {
          value.destroy();
        }
      }
      size += text.length + 1;
      if (size > 32 * 1024 * 1024)
        throw new Error(translate('cs', 'error.utSize'));
      lines.push(text);
    }
    if (rows.length < 500) return lines.join('\n');
  }
}

async function runTests(db, activity, path, schema, coverage) {
  const sql = runnerSql(coverage);
  const input = { test_path: path };
  if (coverage) input.owner = schema;
  const output = { dir: oracledb.BIND_OUT, type: oracledb.CURSOR };
  const binds = { ...input, junit: output };
  if (coverage) binds.coverage = { ...output };
  const timeout = db.callTimeout;
  try {
    db.callTimeout = testTimeout;
    return await activity.run(sql, input, async () => {
      const { outBinds } = await db.execute(sql, binds, {
        autoCommit: false,
        outFormat: oracledb.OUT_FORMAT_ARRAY,
        fetchTypeHandler: (column) =>
          column.dbType === oracledb.DB_TYPE_CLOB
            ? { type: oracledb.STRING }
            : undefined,
      });
      try {
        return {
          junit: await readReport(outBinds.junit),
          coverage: coverage ? await readReport(outBinds.coverage) : null,
        };
      } finally {
        try {
          await outBinds.junit?.close();
        } finally {
          await outBinds.coverage?.close();
        }
      }
    });
  } finally {
    db.callTimeout = timeout;
    await activity.run('ROLLBACK', [], () => db.rollback(), {
      phase: 'transaction',
    });
  }
}

function validName(value) {
  return typeof value === 'string' && /^[A-Z][A-Z0-9_$#]{0,127}$/i.test(value);
}

export async function unitTests(profile, request, records, db, activity) {
  const { action, schema, suite, test, coverage, type, name } = request ?? {};
  const invalid = () => new Error(translate('cs', 'error.utRequest'));
  if (profile.type !== 'oracle' || !validName(schema)) throw invalid();
  if (action === 'list') return records(listSql, [schema], Infinity);
  if (action === 'source') {
    const types = ['PACKAGE BODY', 'TYPE BODY', 'TRIGGER', 'FUNCTION'];
    if (!validName(name) || ![...types, 'PROCEDURE'].includes(type))
      throw invalid();
    return records(sourceSql, [schema, name, type], Infinity);
  }
  if (action !== 'run' || typeof coverage !== 'boolean') throw invalid();
  if (profile.readOnly) throw new Error(translate('cs', 'error.utReadOnly'));
  if (db.transactionInProgress)
    throw new Error(translate('cs', 'error.utTransactionActive'));
  const parts = [schema];
  if (suite !== undefined) parts.push(suite);
  if (test !== undefined) {
    if (!suite) throw invalid();
    parts.push(test);
  }
  if (!parts.every(validName)) throw invalid();
  const owner = request.coverageSchema ?? schema;
  if (!validName(owner)) throw invalid();
  return runTests(db, activity, parts.join('.'), owner, coverage);
}
