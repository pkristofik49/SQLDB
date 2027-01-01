import { remote } from '../engine-defaults.js';
export { oracleTnsIdentity as identity } from './settings.js';
export const name = 'Oracle';
export const defaults = {
  port: 1521,
  oracleMode: 'thin',
  oracleClientLibDir: '',
  oracleConnectionType: 'basic',
  oracleTnsAlias: '',
  oracleConfigDir: '',
};
export const endpointKeys = [
  'host',
  'port',
  'database',
  'ssl',
  'oracleMode',
  'oracleClientLibDir',
  'oracleConnectionType',
  'oracleTnsAlias',
  'oracleConfigDir',
];
export const capabilities = {
  ...remote,
  objectTypes: 'all',
  packages: true,
  proxyUsers: true,
  dbmsOutput: true,
  passwordChange: true,
  recycleBin: true,
  databaseLinks: true,
  utplsql: true,
  objectActions: true,
};
export function definitionOptions(type) {
  if (['DATABASE LINK', 'PUBLIC SYNONYM', 'RECYCLE BIN'].includes(type))
    return [];
  const keys = ['includeSchema', 'transforms'];
  if (type === 'TABLE') keys.push('includeIndexes', 'includeConstraints');
  if (['TABLE', 'VIEW'].includes(type)) keys.push('includeComments');
  if (['TABLE', 'INDEX', 'MATERIALIZED VIEW'].includes(type))
    keys.push('includeStorage');
  return keys;
}
