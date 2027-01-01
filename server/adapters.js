import { translate } from '../shared/i18n.js';
import * as oracle from './oracle/index.js';
import * as postgres from './postgres/index.js';
import * as sqlite from './sqlite/index.js';
export const adapters = Object.freeze({ oracle, postgres, sqlite });
export function adapterFor(type) {
  if (typeof type !== 'string' || !Object.hasOwn(adapters, type))
    throw new Error(translate('cs', 'error.databaseType'));
  return adapters[type];
}
export async function connectAdapter(profile, password, onActivity) {
  return adapterFor(profile.type).connect(profile, password, onActivity);
}
