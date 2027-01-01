import { common, remote } from '../engine-defaults.js';

export const name = 'PostgreSQL';
export const defaults = { port: 5432 };
export const endpointKeys = ['host', 'port', 'database', 'ssl'];
export const capabilities = {
  ...remote,
  objectTypes: [
    ...common.objectTypes,
    'FUNCTION',
    'PROCEDURE',
    'MATERIALIZED VIEW',
    'SEQUENCE',
  ],
};
export function definitionOptions(type) {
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
