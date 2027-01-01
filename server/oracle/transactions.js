export function readOnlyScope(db, profile, activity) {
  // The worker serializes operations on this connection. Nested SELECTs join
  // the current operation's transaction instead of opening one per statement.
  let oracleReadOnlyActive = false;
  async function oracleReadOnly(operation, forceReadOnly = false) {
    if (!(profile.readOnly || forceReadOnly) || oracleReadOnlyActive)
      return operation();
    await activity.run(
      'SET TRANSACTION READ ONLY',
      [],
      () => db.execute('SET TRANSACTION READ ONLY'),
      { phase: 'transaction' },
    );
    oracleReadOnlyActive = true;
    try {
      return await operation();
    } finally {
      try {
        await activity.run('ROLLBACK', [], () => db.rollback(), {
          phase: 'transaction',
        });
      } finally {
        oracleReadOnlyActive = false;
      }
    }
  }
  return oracleReadOnly;
}
export function inTransaction(db) {
  return !!db.transactionInProgress;
}
