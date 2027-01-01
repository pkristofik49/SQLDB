import { quoteIdentifier } from '../definition-sql.js';
import { translate } from '../../shared/i18n.js';

const current = "SYS_CONTEXT('USERENV','CURRENT_SCHEMA')";
const sessionUser = "SYS_CONTEXT('USERENV','SESSION_USER')";
const linkName =
  "CASE WHEN owner='PUBLIC' THEN 'PUBLIC.' || db_link " + 'ELSE db_link END';
const linkFilter = `(owner=wanted OR (owner='PUBLIC' AND wanted=${current}))`;

// Keep the BIN$ identifier as the identity of each dropped version.
// Only direct local targets belong to the selected schema.
const extraSources = new Map([
  [
    'DATABASE LINK',
    `
    SELECT wanted, ${linkName}, 'DATABASE LINK', NULL, NULL, NULL
    FROM all_db_links CROSS JOIN target_schema
    WHERE ${linkFilter}`,
  ],
  [
    'PUBLIC SYNONYM',
    `
    SELECT wanted, s.synonym_name, 'PUBLIC SYNONYM', a.status,
           NULL, s.table_name
    FROM all_synonyms s CROSS JOIN target_schema
    LEFT JOIN all_objects a ON a.owner='PUBLIC'
      AND a.object_type='SYNONYM' AND a.object_name=s.synonym_name
    WHERE s.owner='PUBLIC' AND s.table_owner=wanted AND s.db_link IS NULL`,
  ],
  [
    'RECYCLE BIN',
    `
    SELECT wanted, object_name, 'RECYCLE BIN', NULL, original_name,
           type || ' · ' || droptime
    FROM user_recyclebin CROSS JOIN target_schema
    WHERE wanted=${sessionUser}`,
  ],
]);

function catalogSource(owner, type, binds, hidden) {
  const extra = extraSources.get(type);
  const target = `target_schema AS (SELECT ${owner} AS wanted FROM dual)`;
  const filter = type && !extra ? ` AND object_type=:${binds.push(type)}` : '';
  const schema = type ? owner : '(SELECT wanted FROM target_schema)';
  const skip = type ? [] : hidden.filter((key) => !extraSources.has(key));
  const exclude = skip.map((key) => ':' + binds.push(key)).join(',');
  const regular = `
    SELECT owner, object_name, object_type, status, NULL, NULL
    FROM all_objects a
    WHERE owner=${schema}${filter} AND subobject_name IS NULL
      AND object_type <> 'DATABASE LINK'${
        exclude ? ' AND object_type NOT IN (' + exclude + ')' : ''
      }
      AND NOT (a.owner=${sessionUser} AND a.object_name LIKE 'BIN$%'
        AND EXISTS (SELECT 1 FROM user_recyclebin r
                    WHERE r.object_name=a.object_name))`;
  const sources = type
    ? [extra ?? regular]
    : [
        regular,
        ...[...extraSources]
          .filter(([key]) => !hidden.includes(key))
          .map(([, sql]) => sql),
      ];
  return `WITH ${type && !extra ? '' : target + ','}
    catalog(owner, object_name, object_type, status, label, hint) AS (
      ${sources.join('\n    UNION ALL\n')}
    )`;
}

export async function listOracleObjects(
  records,
  schema,
  type,
  pageSize = 2000,
  hidden = [],
) {
  const objects = [];
  const binds = [];
  const owner = schema == null ? current : `:${binds.push(schema)}`;
  const source = catalogSource(owner, type, binds, hidden);
  const start = binds.length + 1;
  for (let offset = 0; ; offset += pageSize) {
    // ROW_NUMBER also works with older databases supported by Thick mode.
    // Array binds follow occurrence order, even with numeric placeholders.
    const page = await records(
      [
        // Thin reports a leading WITH as unknown during read-only checks.
        'SELECT "schema", "name", "type", label, hint,',
        '  CASE WHEN "type"=\'INDEX\' THEN',
        '    (SELECT i.status FROM all_indexes i',
        '     WHERE i.owner=o."schema" AND i.index_name=o."name")',
        '  WHEN status <> \'VALID\' OR "type" IN (',
        "    'VIEW','MATERIALIZED VIEW','TRIGGER','SYNONYM','PACKAGE',",
        "    'PACKAGE BODY','PROCEDURE','FUNCTION','TYPE','TYPE BODY',",
        "    'JAVA SOURCE','JAVA CLASS','LIBRARY') THEN status",
        '  END AS "status",',
        '  CASE WHEN "type"=\'TRIGGER\' THEN',
        '    (SELECT t.status FROM all_triggers t',
        '     WHERE t.owner=o."schema" AND t.trigger_name=o."name")',
        '  END AS "activation" FROM (',
        source,
        '      SELECT owner AS "schema", object_name AS "name", ' +
          'object_type AS "type", status, label, hint,',
        '        ROW_NUMBER() OVER (ORDER BY object_type, object_name) ' +
          'AS catalog_row',
        '      FROM catalog',
        `  ) o WHERE catalog_row > :${start} AND catalog_row <= :${start + 1}`,
        '    ORDER BY catalog_row',
      ].join('\n'),
      [...binds, offset, offset + pageSize],
      pageSize,
    );
    for (const item of page) objects.push(item);
    if (page.length < pageSize) return objects;
  }
}

export async function oracleExplorerDetail(records, { type, schema, name }) {
  if (!extraSources.has(type)) return null;
  const queries = {
    'PUBLIC SYNONYM': `SELECT table_owner, table_name FROM all_synonyms
      WHERE owner='PUBLIC' AND table_owner=:1 AND synonym_name=:2
        AND db_link IS NULL`,
    'DATABASE LINK': `SELECT owner, db_link, username, host,
             TO_CHAR(created, 'YYYY-MM-DD HH24:MI:SS') AS created
      FROM all_db_links CROSS JOIN (SELECT :1 AS wanted FROM dual)
      WHERE ${linkFilter} AND ${linkName}=:2`,
    'RECYCLE BIN': `SELECT original_name, type, droptime, object_name,
      ts_name, can_undrop, can_purge FROM user_recyclebin
      WHERE ${sessionUser}=:1 AND object_name=:2`,
  };
  const [row] = await records(queries[type], [schema, name], 1);
  if (!row) throw new Error(translate('cs', 'error.objectGone'));
  if (type !== 'PUBLIC SYNONYM') return { properties: row };
  const target = [row.table_owner, row.table_name].map(quoteIdentifier);
  return {
    definition:
      `CREATE PUBLIC SYNONYM ${quoteIdentifier(name)} ` +
      `FOR ${target.join('.')};`,
  };
}

// Read the keys for one owner in a single transaction. A constraint can
// supply the generated name even when the index inherited it.
export async function systemIndexKeys(records, schema) {
  const rows = await records(
    [
      'SELECT i.index_name, i.table_owner, i.table_name, i.index_type,',
      '       i.uniqueness, i.partitioned, i.visibility,',
      '       c.column_position, c.column_name, c.descend,',
      '       e.column_expression, l.column_name AS lob_column',
      'FROM all_indexes i',
      'LEFT JOIN all_ind_columns c ON c.index_owner=i.owner',
      ' AND c.index_name=i.index_name',
      'LEFT JOIN all_ind_expressions e ON e.index_owner=i.owner',
      ' AND e.index_name=i.index_name AND e.column_position=c.column_position',
      "LEFT JOIN all_lobs l ON i.index_type='LOB' AND l.owner=i.owner",
      ' AND l.index_name=i.index_name',
      "WHERE i.owner=:1 AND SUBSTR(i.index_name,1,4)='SYS_'",
      " AND (i.generated='Y' OR EXISTS (",
      '   SELECT 1 FROM all_constraints ac WHERE ac.index_owner=i.owner',
      '   AND ac.index_name=i.index_name AND ac.constraint_name=i.index_name',
      "   AND ac.generated='GENERATED NAME'))",
      'ORDER BY i.index_name, c.column_position',
    ].join('\n'),
    [schema],
    Infinity,
  );
  const indexes = new Map();
  for (const row of rows) {
    const name = row.index_name;
    if (!indexes.has(name))
      indexes.set(name, {
        name,
        owner: row.table_owner,
        table: row.table_name,
        kind: row.index_type,
        unique: row.uniqueness,
        partitioned: row.partitioned,
        visibility: row.visibility,
        columns: [],
      });
    const index = indexes.get(name);
    if (row.lob_column) {
      index.columns = [[row.lob_column, null, null]];
    } else if (row.column_name || row.column_expression) {
      index.columns.push([
        row.column_expression ? null : row.column_name,
        row.column_expression ?? null,
        row.descend,
      ]);
    }
  }
  return [...indexes.values()];
}

export async function oracleObjectExists(records, object) {
  const rows = await records(
    `SELECT 1 AS found FROM all_objects
    WHERE owner=:1 AND object_name=:2 AND object_type=:3
      AND subobject_name IS NULL AND ROWNUM=1`,
    [object.schema, object.name, object.type],
    1,
  );
  return rows.length > 0;
}

export function createCatalog(records, profile) {
  async function currentSchema() {
    const sql =
      "SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') " +
      'AS "schema" FROM dual';
    const [row] = await records(sql, [], 1);
    return row.schema;
  }
  async function schemas(includeCurrent = false) {
    const rows = await records(
      [
        'SELECT DISTINCT owner AS "schema" FROM all_objects',
        'WHERE subobject_name IS NULL',
        includeCurrent
          ? "UNION SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') " +
            'FROM dual'
          : "AND owner<>SYS_CONTEXT('USERENV','CURRENT_SCHEMA')",
        'ORDER BY 1',
      ].join('\n'),
      [],
      Infinity,
    );
    return rows.map((row) => row.schema);
  }
  async function objects(schema, type, hidden = []) {
    if (type && hidden.includes(type)) return [];
    return listOracleObjects(
      records,
      schema,
      type,
      profile.queryOptions?.batchSize,
      hidden,
    );
  }
  return { currentSchema, schemas, objects };
}
