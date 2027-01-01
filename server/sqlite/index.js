import { capabilities as features } from '../../shared/database-engines.js';
import { createAdapter } from '../create-adapter.js';
import * as comparison from './comparison.js';
import { open } from './connection.js';
import { createCatalog } from './catalog.js';
import { structure } from './metadata.js';
import { tableIndexes, tableTriggers } from './table-objects.js';
import { exportKey } from './export-key.js';
import { generateDefinition, source } from './definition.js';
import { browseSessions } from './sessions.js';
export { testConnection, verifySession } from './probe.js';
export { configure } from './profile.js';
export {
  comparison,
  tableIndexes,
  tableTriggers,
  exportKey,
  generateDefinition,
  browseSessions,
};

export const capabilities = features.sqlite;
export function connect(profile, password, onActivity) {
  return createAdapter(profile, password, onActivity, {
    open,
    comparison,
    createCatalog,
    structure,
    tableIndexes,
    tableTriggers,
    exportKey,
    generateDefinition,
    source,
    browseSessions,
    capabilities,
  });
}
