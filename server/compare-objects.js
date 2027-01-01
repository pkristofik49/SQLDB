import { translate } from '../shared/i18n.js';
import { normalizeDefinitionOptions } from '../shared/definition-options.js';
const relations = ['TABLE', 'VIEW', 'MATERIALIZED VIEW'];
const unavailable = () => ({
  error: translate('cs', 'error.definitionMetadataUnavailable'),
});

export async function compareObjects(
  policy,
  request,
  records,
  details,
  objects,
) {
  const { schema, type, names, options, mode } = request ?? {};
  const valid = (s) => typeof s === 'string' && s.length && s.length <= 8192;
  if (
    policy.systemIndexKeys &&
    mode === 'systemIndexKeys' &&
    type === 'INDEX' &&
    valid(schema)
  )
    return policy.systemIndexKeys(records, schema);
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
  const sources = policy.compareSources;
  if (sources && mode === 'definition') {
    const results = await sources(records, schema, type, names, unavailable);
    if (results) return results;
  }
  const results = [];
  // Reuse a single catalog for non-Oracle existence checks in this batch.
  const catalog = policy.directLookup ? undefined : await objects(schema, type);
  for (const name of names) {
    try {
      const object = { schema, type, name };
      const ddl = relations.includes(type) || policy.ddlTypes?.includes(type);
      const data = await details(
        object,
        mode,
        ddl ? settings : undefined,
        catalog,
      );
      if (mode === 'structure') {
        const { columns, comment } = data;
        results.push(columns.length ? { columns, comment } : unavailable());
      } else {
        const definition = policy.normalize
          ? policy.normalize(type, data.definition, options)
          : data.definition;
        results.push(definition?.trim() ? { definition } : unavailable());
      }
    } catch (error) {
      results.push({ error: error.message });
    }
  }
  return results;
}
