import { limits } from '../../shared/runtime-limits.js';
import { translate } from '../../shared/i18n.js';
import oracledb from 'oracledb';
import { connectOracle, expiryWarning } from './connection.js';
import { normalize } from '../query-results.js';
import { inTransaction, readOnlyScope } from './transactions.js';
import { withServerOutput } from './dbms-output.js';
export async function open(profile, password, activity) {
  const db = await connectOracle(profile, password);
  const oracleReadOnly = readOnlyScope(db, profile, activity);
  async function execute(
    sql,
    limit = limits.resultRows,
    binds = [],
    source = 'user',
    forceReadOnly = false,
  ) {
    const readOnly = profile.readOnly || forceReadOnly;

    // Oracle receives the entire PL/SQL block, including the final semicolon.
    const leading = sql.replace(
      /^(?:\s|--[^\r\n]*(?:\r?\n|$)|\/\*[\s\S]*?\*\/)+/,
      '',
    );
    const text = new RegExp(
      '^(?:BEGIN|DECLARE|CREATE\\s+(?:OR\\s+REPLACE\\s+)?(' +
        '?:PACKAGE|PROCEDURE|FUNCTION|TRIGGER))\\b',
      'i',
    ).test(leading)
      ? sql.replace(/\s*\/\s*$/, '')
      : sql.replace(/;\s*$/, '');
    return activity.run(
      text,
      binds,
      async () => {
        if (
          readOnly &&
          (await db.getStatementInfo(text)).statementType !==
            oracledb.STMT_TYPE_SELECT
        ) {
          throw new Error(translate('cs', 'error.readOnly'));
        }
        return oracleReadOnly(async () => {
          const result = await db.execute(text, binds, {
            outFormat: oracledb.OUT_FORMAT_ARRAY,
            resultSet: true,
            autoCommit: !readOnly && profile.autoCommit !== false,
            fetchTypeHandler: (metadata) =>
              [oracledb.DB_TYPE_CLOB, oracledb.DB_TYPE_NCLOB].includes(
                metadata.dbType,
              )
                ? { type: oracledb.STRING }
                : metadata.dbType === oracledb.DB_TYPE_BLOB
                  ? { type: oracledb.BUFFER }
                  : undefined,
          });
          try {
            const rows = [];
            if (result.resultSet) {
              if (Number.isFinite(limit)) {
                rows.push(...(await result.resultSet.getRows(limit + 1)));
              } else {
                while (true) {
                  const size =
                    source === 'internal'
                      ? (profile.queryOptions?.batchSize ?? 2000)
                      : 1000;
                  const batch = await result.resultSet.getRows(size);
                  for (const row of batch) rows.push(row);
                  if (batch.length < size) break;
                }
              }
            }
            return normalize({
              columns: (result.metaData || []).map((c) => ({
                name: c.name,
                type: c.dbTypeName || '',
              })),
              rows: rows.slice(0, limit),
              rowCount: result.resultSet
                ? Math.min(rows.length, limit)
                : (result.rowsAffected ?? null),
              truncated: rows.length > limit,
            });
          } finally {
            if (result.resultSet) await result.resultSet.close();
          }
        }, forceReadOnly);
      },
      { source },
    );
  }
  return {
    db,
    execute,
    inTransaction: () => inTransaction(db),
    close: () => db.close(),
    passwordWarning: expiryWarning(db.warning),
    serverVersion: db.oracleServerVersion,
    read: oracleReadOnly,
    async interrupt() {
      await db.break();
      return true;
    },
    executeWithOutput: (sql, limit, forceReadOnly = false) =>
      oracleReadOnly(
        () =>
          withServerOutput(
            db,
            activity,
            () => execute(sql, limit, [], 'user', forceReadOnly),
            profile.queryOptions,
          ),
        forceReadOnly,
      ),
  };
}
