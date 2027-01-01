import { translate } from '../../shared/i18n.js';
import { metadataType } from '../../shared/oracle/transforms.js';
import { formatComments } from '../definition-comments.js';
async function comments(records, object, options) {
  const binds = [object.schema, object.name];
  const rows = await records(
    [
      'SELECT NULL AS "name", comments AS "comment"',
      'FROM all_tab_comments WHERE owner=:1 AND table_name=:2',
      'UNION ALL SELECT column_name, comments FROM all_col_comments',
      'WHERE owner=:3 AND table_name=:4 AND comments IS NOT NULL',
    ].join('\n'),
    [...binds, ...binds],
    Infinity,
  );
  return formatComments(rows, object, options, true);
}
export async function generateDefinition(
  records,
  object,
  options,
  fetchOracleDdl,
) {
  const parts = [];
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
  let definition;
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
  return definition;
}
