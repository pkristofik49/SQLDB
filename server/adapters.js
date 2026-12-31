import { translate } from '../shared/i18n.js';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import oracledb from 'oracledb';
import { connectOracle } from './oracle.js';
import {
  listOracleObjects,
  oracleExplorerDetail,
  oracleObjectExists,
} from './oracle-catalog.js';
import { createQueryObserver } from './query-activity.js';
import { oracleStructure, postgresStructure } from './object-metadata.js';
import { tableTriggers, tableIndexes } from './table-objects.js';
import { runObjectAction } from './object-actions.js';
import { browseSessions } from './session-browser.js';
import { comparisonBatch } from './comparison.js';
import { unitTests } from './utplsql.js';
import { generateDefinition } from './definition-generator.js';
import { exportKey } from './export-key.js';
import { withServerOutput } from './dbms-output.js';
import {
  oracleDefinition,
  createOracleCatalog,
  checkedTransforms,
} from './oracle-definition.js';
import { metadataType } from '../shared/oracle-transforms.js';
import { normalizeDefinitionOptions } from '../shared/definition-options.js';

const quote = (value) => `"${value.replaceAll('"', '""')}"`;
const scalar = (value) => {
  if (typeof value === 'bigint')
    return value <= BigInt(Number.MAX_SAFE_INTEGER) &&
      value >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  if (value instanceof Uint8Array)
    return { $sqldbBlob: Buffer.from(value).toString('hex').toUpperCase() };
  if (value instanceof Date) return value.toISOString();
  return value;
};
const normalize = (result) => ({
  ...result,
  rows: result.rows.map((row) => row.map(scalar)),
});

function leadingSql(sql) {
  return sql.replace(/^(?:[\s;]|--[^\r\n]*(?:\r?\n|$)|\/\*[\s\S]*?\*\/)+/, '');
}

// SQLite's changes counter survives DDL and transaction commands. A WITH
// statement without result columns also ends in a write.
function sqliteChanges(sql, changes) {
  return /^(?:INSERT|UPDATE|DELETE|REPLACE|WITH)\b/i.test(leadingSql(sql))
    ? Number(changes)
    : null;
}

// Each adapter owns a single connection. Let the driver report transaction
// boundaries, including rollbacks after errors and explicit BEGIN statements.
function needsBegin(type, db, sql) {
  const command = leadingSql(sql);
  if (/^(BEGIN|COMMIT|END|ROLLBACK|RELEASE)\b/i.test(command)) return false;
  if (type === 'postgres')
    return (
      db.getTransactionStatus() === 'I' && !/^(START|ABORT)\b/i.test(command)
    );
  // Avoid holding SQLite read locks for ordinary browsing.
  return (
    !db.isTransaction &&
    !/^(SELECT|VALUES|PRAGMA|EXPLAIN|VACUUM|SAVEPOINT)\b/i.test(command)
  );
}

export async function connectAdapter(profile, password, onActivity) {
  const activity = createQueryObserver(onActivity);
  let db;
  if (profile.type === 'sqlite') {
    const filename = resolve(profile.filename);
    if (!existsSync(filename))
      throw new Error(translate('cs', 'error.sqliteMissing'));
    db = new DatabaseSync(filename, {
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
  } else if (profile.type === 'postgres') {
    db = new pg.Client({
      host: profile.host,
      port: profile.port,
      database: profile.database,
      user: profile.username,
      password,
      ssl: profile.ssl ? { rejectUnauthorized: true } : false,
      connectionTimeoutMillis: 10000,
      statement_timeout: 25000,
      application_name: 'SQLDB',
    });
    db.on('error', () => {});
    await db.connect();
    if (profile.readOnly)
      await activity.run(
        'SET default_transaction_read_only = on',
        [],
        () => db.query('SET default_transaction_read_only = on'),
        { phase: 'setup' },
      );
  } else {
    db = await connectOracle(profile, password);
    db.callTimeout = 25000;
  }

  // The worker serializes operations on this connection. Nested SELECTs join
  // the current operation's transaction instead of opening one per statement.
  let oracleReadOnlyActive = false;
  async function oracleReadOnly(operation, forceReadOnly = false) {
    if (
      profile.type !== 'oracle' ||
      !(profile.readOnly || forceReadOnly) ||
      oracleReadOnlyActive
    )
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

  async function execute(
    sql,
    limit = 1000,
    binds = [],
    source = 'user',
    forceReadOnly = false,
  ) {
    const readOnly = profile.readOnly || forceReadOnly;
    if (
      profile.type !== 'oracle' &&
      !readOnly &&
      profile.autoCommit === false &&
      source === 'user' &&
      needsBegin(profile.type, db, sql)
    ) {
      await activity.run(
        'BEGIN',
        [],
        () =>
          profile.type === 'sqlite' ? db.exec('BEGIN') : db.query('BEGIN'),
        { phase: 'transaction' },
      );
    }
    if (profile.type === 'sqlite') {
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
    if (profile.type === 'postgres') {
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
                  const batch = await result.resultSet.getRows(1000);
                  for (const row of batch) rows.push(row);
                  if (batch.length < 1000) break;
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

  const records = async (sql, binds = [], limit = 10000) => {
    const result = await execute(sql, limit, binds, 'internal');
    return result.rows.map((row) =>
      Object.fromEntries(
        result.columns.map((c, i) => [c.name.toLowerCase(), row[i]]),
      ),
    );
  };
  async function schemas(includeCurrent = false) {
    if (profile.type === 'sqlite') return includeCurrent ? ['main'] : [];
    const rows = await records(
      profile.type === 'oracle'
        ? [
            'SELECT DISTINCT owner AS "schema" FROM all_objects',
            'WHERE subobject_name IS NULL',
            includeCurrent
              ? "UNION SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') " +
                'FROM dual'
              : "AND owner<>SYS_CONTEXT('USERENV','CURRENT_SCHEMA')",
            'ORDER BY 1',
          ].join('\n')
        : [
            'SELECT nspname AS schema FROM pg_namespace',
            "WHERE nspname NOT IN ('pg_catalog','information_schema')",
            "AND nspname !~ '^pg_'",
            includeCurrent
              ? ''
              : 'AND nspname IS DISTINCT FROM current_schema()',
            "AND has_schema_privilege(oid, 'USAGE') ORDER BY nspname",
          ].join('\n'),
      [],
      Infinity,
    );
    return rows.map((row) => row.schema);
  }
  async function objects(schema, type) {
    if (profile.type === 'sqlite')
      return records(
        "SELECT 'main' AS schema, name, upper(type) AS type FROM " +
          "sqlite_schema WHERE name NOT LIKE 'sqlite_%'" +
          (type ? ' AND upper(type)=?' : '') +
          ' ORDER BY type, name',
        type ? [type] : [],
        Infinity,
      );
    if (profile.type === 'postgres')
      return records(
        [
          'SELECT * FROM (',
          '      SELECT n.nspname AS schema, c.relname AS name, CASE ' +
            "c.relkind WHEN 'r' THEN 'TABLE' WHEN 'p' THEN 'TABLE' WHEN " +
            "'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' " +
            "THEN 'SEQUENCE' WHEN 'i' THEN 'INDEX' END AS type,",
          "      CASE WHEN c.relkind='i' THEN CASE WHEN i.indisvalid",
          "        THEN 'VALID' ELSE 'INVALID' END",
          "      WHEN c.relkind='m' THEN CASE WHEN c.relispopulated",
          "        THEN 'POPULATED' ELSE 'NOT POPULATED' END END AS status",
          '      FROM pg_class c JOIN pg_namespace n ON ' +
            'n.oid=c.relnamespace',
          '      LEFT JOIN pg_index i ON i.indexrelid=c.oid',
          "      WHERE c.relkind IN ('r','p','v','m','S','i') AND " +
            "n.nspname NOT IN ('pg_catalog','information_schema') AND " +
            "n.nspname NOT LIKE 'pg_toast%'",
          "      UNION ALL SELECT n.nspname, p.proname || '(' || " +
            "pg_get_function_identity_arguments(p.oid) || ')', CASE " +
            "p.prokind WHEN 'p' THEN 'PROCEDURE' ELSE 'FUNCTION' END, NULL",
          '      FROM pg_proc p JOIN pg_namespace n ON ' +
            'n.oid=p.pronamespace WHERE n.nspname NOT IN ' +
            "('pg_catalog','information_schema') AND p.prokind IN ('f','p')",
          "      UNION ALL SELECT n.nspname, t.tgname || ' ON ' || " +
            "c.relname, 'TRIGGER', CASE t.tgenabled",
          "        WHEN 'O' THEN 'ENABLED' WHEN 'D' THEN 'DISABLED'",
          "        WHEN 'R' THEN 'REPLICA' WHEN 'A' THEN 'ALWAYS' END",
          '      FROM pg_trigger t JOIN pg_class c ON ' +
            'c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace ' +
            'WHERE NOT t.tgisinternal AND n.nspname NOT IN ' +
            "('pg_catalog','information_schema')",
          ') catalog WHERE schema=COALESCE($1, current_schema())' +
            (type ? ' AND type=$2' : ''),
          'ORDER BY 1,3,2',
        ].join('\n'),
        type ? [schema ?? null, type] : [schema ?? null],
        Infinity,
      );
    return listOracleObjects(records, schema, type);
  }

  const getOracleCatalog = createOracleCatalog(records);
  async function details(
    object,
    view = ['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(object.type)
      ? 'structure'
      : 'definition',
    definitionOptions,
    catalog,
  ) {
    if (['triggers', 'indexes'].includes(view) && object.type !== 'TABLE')
      throw new Error(translate('cs', 'error.invalidObjectView'));
    if (profile.type === 'oracle') {
      const special = await oracleExplorerDetail(records, object);
      if (special) return view === 'structure' ? { columns: [] } : special;
    }
    const exists =
      profile.type === 'oracle'
        ? await oracleObjectExists(records, object)
        : (catalog ?? (await objects(object.schema))).some(
            (o) =>
              o.schema === object.schema &&
              o.name === object.name &&
              o.type === object.type,
          );
    if (!exists) throw new Error(translate('cs', 'error.objectGone'));
    const metadata = {};
    if (profile.type === 'oracle' && view === 'definition')
      metadata.oracleCatalog = await getOracleCatalog(object.type);
    if (view === 'definition' && definitionOptions != null) {
      const options = normalizeDefinitionOptions(definitionOptions);
      if (options.transforms) {
        checkedTransforms(metadata.oracleCatalog, options.transforms);
        options.includeSchema = options.transforms.EMIT_SCHEMA ?? true;
      }
      const unchangedSource =
        profile.type === 'oracle' &&
        !options.transforms &&
        !['TABLE', 'VIEW', 'MATERIALIZED VIEW', 'INDEX'].includes(
          object.type,
        ) &&
        options.includeSchema;
      if (!unchangedSource)
        return {
          ...metadata,
          definition: await generateDefinition(
            records,
            profile.type,
            object,
            options,
            async (target, settings) => {
              if (settings.transforms && target.type !== object.type) {
                const catalog = await getOracleCatalog(target.type);
                const transforms = checkedTransforms(
                  catalog,
                  settings.transforms,
                  true,
                );
                settings = { ...settings, transforms };
              }
              return oracleDefinition(db, activity, target, settings);
            },
          ),
        };
    }
    if (view === 'triggers')
      return { triggers: await tableTriggers(records, profile.type, object) };
    if (view === 'indexes')
      return { indexes: await tableIndexes(records, profile.type, object) };
    const relational = ['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(
      object.type,
    );
    let columns = [],
      definition = '',
      comment = null;
    if (view === 'structure') {
      if (relational) {
        if (profile.type === 'sqlite')
          columns = (
            await records('SELECT * FROM pragma_table_xinfo(?)', [object.name])
          ).map((c) => ({
            position: c.cid + 1,
            name: c.name,
            type: c.type,
            nullable: !c.notnull && !c.pk,
            primaryKey: !!c.pk,
            defaultValue: c.dflt_value,
            comment: null,
          }));
        else
          ({ columns, comment } = await (
            profile.type === 'postgres' ? postgresStructure : oracleStructure
          )(records, object));
      }
      return { columns, comment, commentsSupported: profile.type !== 'sqlite' };
    }
    if (profile.type === 'sqlite') {
      const rows = await records(
        'SELECT sql FROM sqlite_schema WHERE name = ? AND upper(type) = ?',
        [object.name, object.type],
      );
      definition = rows[0]?.sql || '';
    } else if (profile.type === 'postgres') {
      if (['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(object.type)) {
        if (object.type !== 'TABLE')
          definition =
            (
              await records(
                'SELECT pg_get_viewdef(to_regclass($1), true) AS definition',
                [`${quote(object.schema)}.${quote(object.name)}`],
              )
            )[0]?.definition || '';
        else {
          ({ columns } = await postgresStructure(records, object, {
            includeComments: false,
          }));
          definition =
            '-- Sloupce a výchozí hodnoty; indexy a triggery ' +
            'jsou samostatné objekty.\nCREATE TABLE ' +
            quote(object.schema) +
            '.' +
            quote(object.name) +
            ' (\n' +
            columns
              .map(
                (c) =>
                  '  ' +
                  quote(c.name) +
                  ' ' +
                  c.type +
                  (c.nullable ? '' : ' NOT NULL') +
                  (c.defaultValue ? ` DEFAULT ${c.defaultValue}` : ''),
              )
              .join(',\n') +
            '\n);';
        }
      } else if (['FUNCTION', 'PROCEDURE'].includes(object.type))
        definition =
          (
            await records(
              'SELECT pg_get_functiondef(p.oid) AS definition FROM ' +
                'pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace ' +
                "WHERE n.nspname=$1 AND p.proname || '(' || " +
                "pg_get_function_identity_arguments(p.oid) || ')'=$2 AND " +
                "p.prokind IN ('f','p')",
              [object.schema, object.name],
            )
          )[0]?.definition || '';
      else if (object.type === 'INDEX')
        definition =
          (
            await records(
              'SELECT pg_get_indexdef(to_regclass($1)) AS definition',
              [`${quote(object.schema)}.${quote(object.name)}`],
            )
          )[0]?.definition || '';
      else if (object.type === 'TRIGGER')
        definition =
          (
            await records(
              'SELECT pg_get_triggerdef(t.oid,true) AS definition FROM ' +
                'pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN ' +
                'pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 ' +
                "AND t.tgname || ' ON ' || c.relname=$2",
              [object.schema, object.name],
            )
          )[0]?.definition || '';
      else
        definition = JSON.stringify(
          await records(
            'SELECT * FROM pg_sequences WHERE schemaname=$1 ' +
              'AND sequencename=$2',
            [object.schema, object.name],
          ),
          null,
          2,
        );
    } else {
      try {
        definition =
          (
            await records(
              'SELECT DBMS_METADATA.GET_DDL(:1, :2, :3) AS ' +
                '"definition" FROM ' +
                'dual',
              [metadataType(object.type), object.name, object.schema],
            )
          )[0]?.definition?.trimStart() || '';
      } catch {
        definition =
          (
            await records(
              'SELECT text FROM all_source WHERE owner=:1 AND ' +
                'name=:2 AND type=:3 ORDER BY ' +
                'line',
              [object.schema, object.name, object.type],
            )
          )
            .map((r) => r.text)
            .join('') || '-- Definice není pro tohoto uživatele dostupná.';
      }
    }
    return { ...metadata, definition };
  }
  function inTransaction() {
    if (profile.type === 'sqlite') return db.isTransaction;
    if (profile.type === 'postgres')
      return ['T', 'E'].includes(db.getTransactionStatus?.());
    return !!db.transactionInProgress;
  }
  return {
    execute,
    executeWithOutput: (sql, limit) =>
      oracleReadOnly(() =>
        withServerOutput(db, activity, () => execute(sql, limit)),
      ),
    inTransaction,
    exportKey: (table) =>
      oracleReadOnly(() => exportKey(records, profile.type, table)),
    async exportRows(sql) {
      if (profile.type !== 'sqlite' && inTransaction())
        throw new Error(translate('cs', 'export.transactionActive'));
      try {
        return await execute(sql, Infinity, [], 'user', true);
      } finally {
        if (profile.type === 'sqlite' && !profile.readOnly)
          await activity.run(
            'PRAGMA query_only=OFF',
            [],
            () => db.exec('PRAGMA query_only=OFF'),
            { phase: 'setup' },
          );
      }
    },
    schemas: (all) => oracleReadOnly(() => schemas(all)),
    utplsql: (request) => unitTests(profile, request, records, db, activity),
    compare: (request) =>
      oracleReadOnly(() =>
        comparisonBatch(profile.type, request, records, details, objects),
      ),
    monitor: (request) =>
      oracleReadOnly(() =>
        browseSessions(profile, request, records, db.oracleServerVersion),
      ),
    objects: (schema, type) => oracleReadOnly(() => objects(schema, type)),
    objectAction: (request) =>
      runObjectAction(
        {
          profile,
          records,
          execute,
          inTransaction,
          definition: (object) =>
            oracleDefinition(db, activity, object, {
              transforms: { SQLTERMINATOR: true, EMIT_SCHEMA: true },
            }),
        },
        request,
      ),
    details: (...args) => oracleReadOnly(() => details(...args)),
    close: () => (profile.type === 'postgres' ? db.end() : db.close()),
  };
}
