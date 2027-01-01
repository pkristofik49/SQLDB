import { translate } from '../../shared/i18n.js';
import { terminateSql } from '../definition-sql.js';

export async function generateDefinition(records, object, options) {
  const parts = [];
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

  const definition = parts.join('\n\n');
  if (!definition)
    throw new Error(translate('cs', 'error.definitionMetadataUnavailable'));
  return definition;
}
export async function source(records, object) {
  let definition;
  const rows = await records(
    'SELECT sql FROM sqlite_schema WHERE name = ? AND upper(type) = ?',
    [object.name, object.type],
  );
  definition = rows[0]?.sql || '';
  return definition;
}
