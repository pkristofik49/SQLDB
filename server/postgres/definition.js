import { translate } from '../../shared/i18n.js';
import { postgresStructure } from './metadata.js';
import {
  quoteIdentifier as quote,
  qualifiedName,
  terminateSql,
  omitSchema,
} from '../definition-sql.js';
import { formatComments } from '../definition-comments.js';
async function comments(records, object, options) {
  const binds = [object.schema, object.name];
  const rows = await records(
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
  return formatComments(rows, object, options, false);
}
export async function generateDefinition(records, object, options) {
  const parts = [];
  const name = qualifiedName(object, options.includeSchema);
  if (object.type === 'TABLE') {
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
    options.includeComments &&
    ['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(object.type)
  )
    parts.push(...(await comments(records, object, options)));
  const definition = parts.join('\n\n');
  if (!definition)
    throw new Error(translate('cs', 'error.definitionMetadataUnavailable'));
  return definition;
}
export async function source(records, object) {
  let definition, columns;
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
        await records('SELECT pg_get_indexdef(to_regclass($1)) AS definition', [
          `${quote(object.schema)}.${quote(object.name)}`,
        ])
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
  return definition;
}
