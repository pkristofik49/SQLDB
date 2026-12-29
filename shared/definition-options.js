export const defaultDefinitionOptions = Object.freeze({
  includeSchema: true,
  includeIndexes: false,
  includeComments: false,
  includeConstraints: true,
  includeStorage: true,
});

export function normalizeDefinitionOptions(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.entries(value).some(
      ([key, enabled]) =>
        !Object.hasOwn(defaultDefinitionOptions, key) ||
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
  if (
    ![
      'TABLE',
      'VIEW',
      'MATERIALIZED VIEW',
      'INDEX',
      'SEQUENCE',
      'SYNONYM',
      'TRIGGER',
      'PACKAGE',
      'PACKAGE BODY',
      'PROCEDURE',
      'FUNCTION',
      'TYPE',
      'TYPE BODY',
    ].includes(type)
  )
    return [];
  const keys = ['includeSchema'];
  if (type === 'TABLE') keys.push('includeIndexes', 'includeConstraints');
  if (['TABLE', 'VIEW'].includes(type)) keys.push('includeComments');
  if (['TABLE', 'INDEX', 'MATERIALIZED VIEW'].includes(type))
    keys.push('includeStorage');
  return keys;
}
