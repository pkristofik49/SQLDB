import { leadingSql } from '../query-results.js';
export function inTransaction(db) {
  return ['T', 'E'].includes(db.getTransactionStatus?.());
}
export function needsBegin(db, sql) {
  const command = leadingSql(sql);
  if (/^(BEGIN|COMMIT|END|ROLLBACK|RELEASE)\b/i.test(command)) return false;
  return (
    db.getTransactionStatus() === 'I' && !/^(START|ABORT)\b/i.test(command)
  );
}
