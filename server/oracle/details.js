import { oracleExplorerDetail, oracleObjectExists } from './catalog.js';
import { generateDefinition, source } from './definition.js';
import {
  oracleDefinition,
  createOracleCatalog,
  checkedTransforms,
} from './transforms.js';
import { normalizeDefinitionOptions } from '../../shared/definition-options.js';
export function oracleDetails(records, db, activity) {
  const getOracleCatalog = createOracleCatalog(records);
  return {
    special: (object) => oracleExplorerDetail(records, object),
    exists: (object) => oracleObjectExists(records, object),
    async definition(object, definitionOptions) {
      const metadata = { oracleCatalog: await getOracleCatalog(object.type) };
      if (definitionOptions != null) {
        const options = normalizeDefinitionOptions(definitionOptions);
        if (options.transforms) {
          checkedTransforms(metadata.oracleCatalog, options.transforms);
          options.includeSchema = options.transforms.EMIT_SCHEMA ?? true;
        }
        const unchangedSource =
          !options.transforms &&
          !['TABLE', 'VIEW', 'MATERIALIZED VIEW', 'INDEX'].includes(
            object.type,
          ) &&
          options.includeSchema;
        if (!unchangedSource)
          return {
            ...metadata,
            definition: await generateDefinition(
              records,
              object,
              options,
              async (target, settings) => {
                if (settings.transforms && target.type !== object.type) {
                  const catalog = await getOracleCatalog(target.type);
                  const transforms = checkedTransforms(
                    catalog,
                    settings.transforms,
                    true,
                  );
                  settings = { ...settings, transforms };
                }
                return oracleDefinition(db, activity, target, settings);
              },
            ),
          };
      }
      return { ...metadata, definition: await source(records, object) };
    },
  };
}
