import { postgresStructure } from './object-metadata.js';
import { translate } from '../shared/i18n.js';
import {
  quoteIdentifier as quote,
  quoteLiteral,
  qualifiedName,
  terminateSql,
  omitSchema,
} from './definition-sql.js';

async function comments(records, dialect, object, options) {
  const oracle = dialect === 'oracle';
  const binds = [object.schema, object.name];
  const rows = oracle
    ? await records(
        [
          'SELECT NULL AS "name", comments AS "comment"',
          'FROM all_tab_comments WHERE owner=:1 AND table_name=:2',
          'UNION ALL SELECT column_name, comments FROM all_col_comments',
          'WHERE owner=:3 AND table_name=:4 AND comments IS NOT NULL',
        ].join('\n'),
        [...binds, ...binds],
        Infinity,
      )
    : await records(
        [
          "SELECT NULL AS name, obj_description(c.oid,'pg_class') AS comment",
          'FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace',
          'WHERE n.nspname=$1 AND c.relname=$2',
          'UNION ALL SELECT a.attname, col_description(c.oid,a.attnum)',
          'FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid',
          'JOIN pg_namespace n ON n.oid=c.relnamespace',
          'WHERE n.nspname=$1 AND c.relname=$2 AND a.attnum>0',
          'AND NOT a.attisdropped',
        ].join('\n'),
        binds,
        Infinity,
      );
  const name = qualifiedName(object, options.includeSchema);
  const end =
    oracle && options.transforms && !options.transforms.SQLTERMINATOR
      ? ''
      : ';';
  // Object first, then exact column names, independent of DB collation.
  return rows
    .filter((row) => row.comment != null)
    .sort((a, b) => {
      if (a.name === b.name) return 0;
      if (a.name == null) return -1;
      if (b.name == null) return 1;
      return a.name < b.name ? -1 : 1;
    })
    .map(
      (row) =>
        `COMMENT ON ${
          row.name == null
            ? `${oracle ? 'TABLE' : object.type} ${name}`
            : `COLUMN ${name}.${quote(row.name)}`
        } IS ${quoteLiteral(row.comment)}${end}`,
    );
}

export async function generateDefinition(
  records,
  dialect,
  object,
  options,
  fetchOracleDdl,
) {
  const parts = [];
  const name = qualifiedName(object, options.includeSchema);
  if (dialect === 'oracle') {
    parts.push(await fetchOracleDdl(object, options));
    if (object.type === 'TABLE' && options.includeIndexes) {
      const indexes = await records(
        [
          'SELECT i.owner AS "schema", i.index_name AS "name"',
          'FROM all_indexes i WHERE i.table_owner=:1 AND i.table_name=:2',
          "AND i.index_type<>'LOB'",
          'AND NOT EXISTS (SELECT 1 FROM all_constraints c',
          'WHERE c.index_owner=i.owner AND c.index_name=i.index_name',
          "AND c.constraint_type IN ('P','U'))",
          'ORDER BY i.owner,i.index_name',
        ].join('\n'),
        [object.schema, object.name],
        Infinity,
      );
      for (const index of indexes)
        parts.push(await fetchOracleDdl({ ...index, type: 'INDEX' }, options));
    }
  } else if (dialect === 'sqlite') {
    const rows = await records(
      'SELECT sql FROM sqlite_schema WHERE name=? AND upper(type)=?',
      [object.name, object.type],
    );
    if (rows[0]?.sql) parts.push(terminateSql(rows[0].sql));
    if (object.type === 'TABLE' && options.includeIndexes) {
      const indexes = await records(
        "SELECT sql FROM sqlite_schema WHERE type='index' AND tbl_name=? " +
          'AND sql IS NOT NULL ORDER BY name',
        [object.name],
        Infinity,
      );
      parts.push(...indexes.map((index) => terminateSql(index.sql)));
    }
  } else if (object.type === 'TABLE') {
    const { columns } = await postgresStructure(records, object, {
      includeComments: false,
    });
    const entries = columns.map(
      (column) =>
        `  ${quote(column.name)} ${column.type}` +
        (column.defaultValue != null ? ` DEFAULT ${column.defaultValue}` : '') +
        (column.nullable ? '' : ' NOT NULL'),
    );
    if (options.includeConstraints) {
      const constraints = await records(
        [
          'SELECT con.conname AS name, pg_get_constraintdef(con.oid, true)',
          'AS definition FROM pg_constraint con',
          'JOIN pg_class c ON c.oid=con.conrelid',
          'JOIN pg_namespace n ON n.oid=c.relnamespace',
          'WHERE n.nspname=$1 AND c.relname=$2 ' +
            "AND con.contype IN ('p','u','f','c','x')",
          'ORDER BY con.conname',
        ].join('\n'),
        [object.schema, object.name],
        Infinity,
      );
      entries.push(
        ...constraints.map(
          (constraint) =>
            `  CONSTRAINT ${quote(constraint.name)} ${constraint.definition}`,
        ),
      );
    }
    parts.push(`CREATE TABLE ${name} (\n${entries.join(',\n')}\n);`);
    if (options.includeIndexes) {
      const indexes = await records(
        [
          'SELECT pg_get_indexdef(i.indexrelid) AS definition FROM pg_index i',
          'JOIN pg_class c ON c.oid=i.indrelid',
          'JOIN pg_namespace n ON n.oid=c.relnamespace',
          'WHERE n.nspname=$1 AND c.relname=$2',
          'AND NOT EXISTS (SELECT 1 FROM pg_constraint con',
          'WHERE con.conindid=i.indexrelid ' +
            "AND con.contype IN ('p','u','x')) ORDER BY i.indexrelid",
        ].join('\n'),
        [object.schema, object.name],
        Infinity,
      );
      parts.push(
        ...indexes.map((index) =>
          terminateSql(
            options.includeSchema
              ? index.definition
              : omitSchema(index.definition, object.schema),
          ),
        ),
      );
    }
  } else {
    const rows = await records(
      'SELECT pg_get_viewdef(to_regclass($1), true) AS definition',
      [qualifiedName(object, true)],
    );
    if (rows[0]?.definition)
      parts.push(
        `CREATE ${object.type} ${name} AS\n` + terminateSql(rows[0].definition),
      );
  }
  if (
    dialect !== 'sqlite' &&
    options.includeComments &&
    ['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(object.type)
  )
    parts.push(...(await comments(records, dialect, object, options)));
  const definition = parts.join('\n\n');
  if (!definition)
    throw new Error(translate('cs', 'error.definitionMetadataUnavailable'));
  return definition;
}
