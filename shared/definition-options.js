export const defaultDefinitionOptions = Object.freeze({
  includeSchema: true,
  includeIndexes: false,
  includeComments: false,
  includeConstraints: true,
  includeStorage: true,
  // Applied locally to displayed and copied SQL, never sent to Oracle.
  omitEditionClause: false,
  omitTriggerEnable: false,
});

function validTransforms(input) {
  return (
    input &&
    typeof input === 'object' &&
    !Array.isArray(input) &&
    Object.entries(input).every(
      ([name, value]) =>
        /^[A-Z][A-Z0-9_]{0,127}$/.test(name) &&
        (typeof value === 'boolean' ||
          Number.isFinite(value) ||
          (typeof value === 'string' && value.length <= 2000)),
    )
  );
}

export function normalizeDefinitionOptions(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.entries(value).some(([key, enabled]) =>
      key === 'transforms'
        ? !validTransforms(enabled)
        : !Object.hasOwn(defaultDefinitionOptions, key) ||
          typeof enabled !== 'boolean',
    )
  )
    throw new Error('Invalid definition options');
  return { ...defaultDefinitionOptions, ...value };
}

export function definitionCapabilities(dialect, type) {
  if (dialect === 'sqlite') return type === 'TABLE' ? ['includeIndexes'] : [];
  if (dialect === 'postgres') {
    if (type === 'TABLE')
      return [
        'includeSchema',
        'includeIndexes',
        'includeComments',
        'includeConstraints',
      ];
    return ['VIEW', 'MATERIALIZED VIEW'].includes(type)
      ? ['includeSchema', 'includeComments']
      : [];
  }
  if (dialect !== 'oracle') return [];
  if (['DATABASE LINK', 'PUBLIC SYNONYM', 'RECYCLE BIN'].includes(type))
    return [];
  const keys = ['includeSchema', 'transforms'];
  if (type === 'TABLE') keys.push('includeIndexes', 'includeConstraints');
  if (['TABLE', 'VIEW'].includes(type)) keys.push('includeComments');
  if (['TABLE', 'INDEX', 'MATERIALIZED VIEW'].includes(type))
    keys.push('includeStorage');
  return keys;
}
