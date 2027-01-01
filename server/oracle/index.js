import { capabilities as features } from '../../shared/database-engines.js';
import { createAdapter } from '../create-adapter.js';
import * as comparison from './comparison.js';
import { open } from './driver.js';
import { createCatalog } from './catalog.js';
import { oracleStructure as structure } from './metadata.js';
import { tableIndexes, tableTriggers } from './table-objects.js';
import { exportKey } from './export-key.js';
import { generateDefinition, source } from './definition.js';
import { browseSessions } from './sessions.js';
import { oracleDetails } from './details.js';
import { unitTests } from './utplsql.js';
import { oracleDefinition } from './transforms.js';
import { runObjectAction } from './object-actions.js';

export { changePassword } from './connection.js';
export { testConnection } from './probe.js';
export { configure } from './profile.js';
export {
  comparison,
  tableIndexes,
  tableTriggers,
  exportKey,
  generateDefinition,
  browseSessions,
};
export { monitorQuery } from './sessions.js';

function extensions({
  profile,
  records,
  execute,
  db,
  activity,
  inTransaction,
}) {
  return {
    utplsql: (request) => unitTests(profile, request, records, db, activity),
    objectAction: (request) =>
      runObjectAction(
        {
          profile,
          records,
          execute,
          inTransaction,
          definition: (object) =>
            oracleDefinition(db, activity, object, {
              transforms: { SQLTERMINATOR: true, EMIT_SCHEMA: true },
            }),
        },
        request,
      ),
  };
}
export const capabilities = features.oracle;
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
    extensions,
    customDetails: oracleDetails,
  });
}
