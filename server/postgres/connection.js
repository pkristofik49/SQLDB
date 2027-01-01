import { limits } from '../../shared/runtime-limits.js';
import { translate } from '../../shared/i18n.js';
import pg from 'pg';
import { normalize } from '../query-results.js';
import { inTransaction, needsBegin } from './transactions.js';

export async function open(profile, password, activity) {
  const pgConfig = {
    host: profile.host,
    port: profile.port,
    database: profile.database,
    user: profile.username,
    password,
    ssl: profile.ssl ? { rejectUnauthorized: true } : false,
    connectionTimeoutMillis: 10000,
    application_name: 'SQLDB',
  };
  const db = new pg.Client(pgConfig);
  db.on('error', () => {});
  await db.connect();
  if (profile.readOnly)
    await activity.run(
      'SET default_transaction_read_only = on',
      [],
      () => db.query('SET default_transaction_read_only = on'),
      { phase: 'setup' },
    );
  let pgTimeout;
  async function execute(
    sql,
    limit = limits.resultRows,
    binds = [],
    source = 'user',
    forceReadOnly = false,
  ) {
    const readOnly = profile.readOnly || forceReadOnly;
    const duration = profile.queryOptions?.duration;
    if (Number.isInteger(duration)) {
      const state = db.getTransactionStatus();
      if (state === 'E' && /^COMMIT\s*;?$/i.test(sql.trim()))
        throw new Error(translate('cs', 'editor.aborted'));
      if (state === 'T') {
        // A rollback must not restore a stale limit for the next statement.
        await db.query('SET LOCAL statement_timeout = ' + duration);
      } else if (state !== 'E' && pgTimeout !== duration) {
        await db.query('SET statement_timeout = ' + duration);
        pgTimeout = duration;
      }
    }
    if (
      !readOnly &&
      profile.autoCommit === false &&
      source === 'user' &&
      needsBegin(db, sql)
    ) {
      await activity.run('BEGIN', [], () => db.query('BEGIN'), {
        phase: 'transaction',
      });
    }
    if (readOnly) {
      let existingTransaction = false;
      const notice = (message) => {
        if (message.code === '25001') existingTransaction = true;
      };
      if (forceReadOnly) db.on('notice', notice);
      try {
        await activity.run(
          'BEGIN READ ONLY',
          [],
          () => db.query('BEGIN READ ONLY'),
          { phase: 'transaction' },
        );
      } finally {
        if (forceReadOnly) db.removeListener('notice', notice);
      }
      if (existingTransaction)
        throw new Error(translate('cs', 'export.transactionActive'));
    }
    try {
      return await activity.run(
        sql,
        binds,
        () =>
          new Promise((resolveQuery, reject) => {
            const rows = [];
            const query = new pg.Query({
              text: sql,
              values: binds,
              rowMode: 'array',
              queryMode: 'extended',
            });
            query.on('row', (row) => {
              if (rows.length <= limit) rows.push(row);
            });
            query.on('error', reject);
            query.on('end', (result) =>
              resolveQuery(
                normalize({
                  columns: result.fields.map((f) => ({
                    name: f.name,
                    type: String(f.dataTypeID),
                  })),
                  rows: rows.slice(0, limit),
                  rowCount:
                    result.rowCount ??
                    (result.fields.length
                      ? Math.min(rows.length, limit)
                      : null),
                  truncated: rows.length > limit,
                }),
              ),
            );
            db.query(query);
          }),
        { source },
      );
    } finally {
      if (readOnly)
        await activity.run('ROLLBACK', [], () => db.query('ROLLBACK'), {
          phase: 'transaction',
        });
    }
  }
  return {
    db,
    execute,
    inTransaction: () => inTransaction(db),
    close: () => db.end(),
    async interrupt(stillRunning) {
      // PostgreSQL cannot process another command on the busy connection.
      const control = new pg.Client({ ...pgConfig, query_timeout: 5000 });
      control.on('error', () => {});
      try {
        await control.connect();
        if (!stillRunning()) return false;
        const result = await control.query(
          'SELECT pg_cancel_backend($1) AS requested',
          [db.processID],
        );
        return result.rows[0].requested;
      } finally {
        await control.end();
      }
    },
  };
}
