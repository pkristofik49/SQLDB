import { common } from '../engine-defaults.js';

export const name = 'SQLite';
export const defaults = { filename: '' };
export const endpointKeys = ['filename'];
export const capabilities = common;
export function definitionOptions(type) {
  return type === 'TABLE' ? ['includeIndexes'] : [];
}
