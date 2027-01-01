import { leadingSql } from '../query-results.js';
export function inTransaction(db) {
  return db.isTransaction;
}
export function needsBegin(db, sql) {
  const command = leadingSql(sql);
  if (/^(BEGIN|COMMIT|END|ROLLBACK|RELEASE)\b/i.test(command)) return false;
  // Avoid holding SQLite read locks for ordinary browsing.
  return (
    !db.isTransaction &&
    !/^(SELECT|VALUES|PRAGMA|EXPLAIN|VACUUM|SAVEPOINT)\b/i.test(command)
  );
}
