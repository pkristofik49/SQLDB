import { tokenize } from '../sql-statements.js';
import { omitTableStorage } from './storage.js';
import { sortTableConstraints } from './constraints.js';
import { sequenceText } from './sequence-comparison.js';
export { indexNameEnd, indexOptions, matchSystemIndexes } from './indexes.js';

export const batchSize = 8;

export function options(settings) {
  const { oracleCode, mode } = settings;
  if (mode !== 'definition') return settings;
  return {
    ...settings,
    ...oracleCode,
    ignoreCase: !oracleCode.caseSensitive,
  };
}

export function display(text, settings, type, key) {
  if (settings.mode !== 'definition') return text;
  if (type === 'SEQUENCE') return sequenceText(text, settings.sequence);
  if (type !== 'TABLE') return text;
  const ddl = settings.ignoreStorage ? omitTableStorage(text) : text;
  return sortTableConstraints(ddl, key);
}

export const types = [
  'TABLE',
  'VIEW',
  'MATERIALIZED VIEW',
  'INDEX',
  'TRIGGER',
  'SEQUENCE',
  'SYNONYM',
  'PACKAGE',
  'PACKAGE BODY',
  'PROCEDURE',
  'FUNCTION',
  'TYPE',
  'TYPE BODY',
];
export function schema(profile, objects) {
  const login = profile.username?.trim() || '';
  const proxy = profile.proxySchema || login.match(/\[([^\]]+)\]$/)?.[1];
  return (proxy || login).trim().toUpperCase();
}
// Match only the table storage clause at the end of CREATE TABLE. A column
// exclusion, partition option or a later COMMENT statement must stay intact.
export function trailingNoInmemory(text) {
  if (!/\bNO\s+INMEMORY\b/i.test(text)) return null;
  const tokens = tokenize(text, 'oracle');
  if (tokens[0]?.word !== 'CREATE') return null;
  const stop = tokens.findIndex((t) => t.word === ';');
  const end = stop < 0 ? tokens.length : stop;
  const no = tokens[end - 2];
  const memory = tokens[end - 1];
  if (no?.word !== 'NO' || memory?.word !== 'INMEMORY') return null;
  const head = tokens.slice(0, end - 2);
  if (
    !head.some((t) => t.word === 'TABLE') ||
    !head.some((t) => t.word === ')') ||
    head.some((t) => t.word === 'SELECT')
  )
    return null;
  return { start: head.at(-1).end, end: memory.end };
}
