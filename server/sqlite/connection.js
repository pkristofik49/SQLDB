import { limits } from '../../shared/runtime-limits.js';
import { translate } from '../../shared/i18n.js';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalize, leadingSql } from '../query-results.js';
import { inTransaction, needsBegin } from './transactions.js';
// SQLite's changes counter survives DDL and transaction commands. A WITH
// statement without result columns also ends in a write.
function sqliteChanges(sql, changes) {
  return /^(?:INSERT|UPDATE|DELETE|REPLACE|WITH)\b/i.test(leadingSql(sql))
    ? Number(changes)
    : null;
}
export async function open(profile, password, activity) {
  const filename = resolve(profile.filename);
  if (!existsSync(filename))
    throw new Error(translate('cs', 'error.sqliteMissing'));
  const db = new DatabaseSync(filename, {
    readOnly: profile.readOnly,
    timeout: 5000,
    allowExtension: false,
  });
  await activity.run(
    'PRAGMA foreign_keys=ON',
    [],
    () => db.exec('PRAGMA foreign_keys=ON'),
    { phase: 'setup' },
  );
  async function run(
    sql,
    limit = limits.resultRows,
    binds = [],
    source = 'user',
    forceReadOnly = false,
  ) {
    const readOnly = profile.readOnly || forceReadOnly;

    if (
      !readOnly &&
      profile.autoCommit === false &&
      source === 'user' &&
      needsBegin(db, sql)
    ) {
      await activity.run('BEGIN', [], () => db.exec('BEGIN'), {
        phase: 'transaction',
      });
    }
    if (readOnly)
      await activity.run(
        'PRAGMA query_only=ON',
        [],
        () => db.exec('PRAGMA query_only=ON'),
        { phase: 'setup' },
      );
    return activity.run(
      sql,
      binds,
      () => {
        const statement = db.prepare(sql);
        const tail = sql
          .slice(statement.sourceSQL.length)
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/--[^\r\n]*/g, '')
          .trim();
        if (tail) throw new Error(translate('cs', 'error.singleStatement'));
        statement.setReadBigInts(true);
        statement.setReturnArrays(true);
        const columns = statement
          .columns()
          .map((c) => ({ name: c.name, type: c.type || '' }));
        if (columns.length) {
          const rows = [];
          for (const row of statement.iterate(...binds)) {
            rows.push(row);
            if (rows.length > limit) break;
          }
          return normalize({
            columns,
            rows: rows.slice(0, limit),
            rowCount: Math.min(rows.length, limit),
            truncated: rows.length > limit,
          });
        }
        const result = statement.run(...binds);
        return {
          columns: [],
          rows: [],
          rowCount: sqliteChanges(sql, result.changes),
          truncated: false,
        };
      },
      { source },
    );
  }
  async function execute(sql, limit, binds, source, forceReadOnly) {
    const temporary = forceReadOnly && !profile.readOnly;
    const active = inTransaction(db);
    try {
      return await run(sql, limit, binds, source, forceReadOnly);
    } finally {
      if (temporary) {
        if (!active && inTransaction(db)) db.exec('ROLLBACK');
        await activity.run(
          'PRAGMA query_only=OFF',
          [],
          () => db.exec('PRAGMA query_only=OFF'),
          { phase: 'setup' },
        );
      }
    }
  }
  return {
    db,
    execute,
    inTransaction: () => inTransaction(db),
    close: () => db.close(),
    async interrupt() {
      return false;
    },
    exportRows: (sql) => execute(sql, Infinity, [], 'user', true),
  };
}
