import { translate } from '../shared/i18n.js';
import { systemIndexKeys } from './oracle-catalog.js';
import { normalizeDefinitionOptions } from '../shared/definition-options.js';

const sourceKinds = new Set([
  'PACKAGE',
  'PACKAGE BODY',
  'TYPE',
  'TYPE BODY',
  'PROCEDURE',
  'FUNCTION',
  'TRIGGER',
]);
const relations = ['TABLE', 'VIEW', 'MATERIALIZED VIEW'];
const unavailable = () => ({
  error: translate('cs', 'error.definitionMetadataUnavailable'),
});

// Fetch each specification independently of its body. ALL_SOURCE also works
// for accessible code where DBMS_METADATA.GET_DDL is restricted.
async function sources(records, schema, type, names) {
  const slots = names.map((_, i) => ':' + (i + 3)).join(',');
  const lines = await records(
    [
      'SELECT name, text FROM all_source WHERE owner=:1 AND type=:2',
      'AND name IN (' + slots + ') ORDER BY name, line',
    ].join('\n'),
    [schema, type, ...names],
    Infinity,
  );
  const code = new Map();
  for (const { name, text } of lines) {
    if (!code.has(name)) code.set(name, []);
    code.get(name).push(text ?? '');
  }
  return names.map((name) => {
    const definition = code.get(name)?.join('');
    return definition?.trim() ? { definition } : unavailable();
  });
}

export async function comparisonBatch(
  engine,
  request,
  records,
  details,
  objects,
) {
  const { schema, type, names, options, mode } = request ?? {};
  const valid = (s) => typeof s === 'string' && s.length && s.length <= 8192;
  if (
    engine === 'oracle' &&
    mode === 'systemIndexKeys' &&
    type === 'INDEX' &&
    valid(schema)
  )
    return systemIndexKeys(records, schema);
  if (
    !valid(schema) ||
    !valid(type) ||
    !Array.isArray(names) ||
    !names.length ||
    names.length > 20 ||
    !names.every(valid) ||
    !['definition', 'structure'].includes(mode) ||
    (mode === 'structure' && !relations.includes(type))
  )
    throw new Error(translate('cs', 'error.invalidObject'));
  const settings = normalizeDefinitionOptions({
    includeComments: options?.includeComments ?? false,
    includeStorage: options?.includeStorage ?? false,
    includeConstraints: options?.includeConstraints ?? true,
  });
  if (engine === 'oracle' && sourceKinds.has(type))
    return sources(records, schema, type, names);
  if (engine === 'sqlite' && mode === 'definition') {
    const slots = names.map(() => '?').join(',');
    const rows = await records(
      'SELECT name, sql FROM sqlite_schema WHERE upper(type)=? ' +
        'AND name IN (' +
        slots +
        ')',
      [type, ...names],
    );
    const sql = new Map(rows.map((row) => [row.name, row.sql]));
    return names.map((name) =>
      sql.get(name) ? { definition: sql.get(name) } : unavailable(),
    );
  }
  const results = [];
  // Reuse a single catalog for non-Oracle existence checks in this batch.
  const catalog = engine === 'oracle' ? undefined : await objects(schema, type);
  for (const name of names) {
    try {
      const object = { schema, type, name };
      const ddl =
        relations.includes(type) || (engine === 'oracle' && type === 'INDEX');
      const data = await details(
        object,
        mode,
        ddl ? settings : undefined,
        catalog,
      );
      if (mode === 'structure') {
        const { columns, comment } = data;
        results.push(columns.length ? { columns, comment } : unavailable());
      } else if (engine === 'postgres' && type === 'SEQUENCE') {
        const [sequence] = JSON.parse(data.definition);
        if (!sequence) results.push(unavailable());
        else {
          if (options?.sequence?.compareCurrent !== true)
            delete sequence.last_value;
          if (options?.sequence?.compareMin === false)
            delete sequence.min_value;
          if (options?.ignoreSchema) delete sequence.schemaname;
          results.push({ definition: JSON.stringify(sequence, null, 2) });
        }
      } else {
        const { definition } = data;
        const missingSequence =
          engine === 'oracle' &&
          type === 'SEQUENCE' &&
          !/^\s*CREATE\s+SEQUENCE\b/i.test(definition);
        results.push(
          definition?.trim() && !missingSequence
            ? { definition }
            : unavailable(),
        );
      }
    } catch (error) {
      results.push({ error: error.message });
    }
  }
  return results;
}
