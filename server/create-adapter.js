import { translate } from '../shared/i18n.js';
import { createQueryObserver } from './query-activity.js';
import { compareObjects } from './compare-objects.js';
import { normalizeDefinitionOptions } from '../shared/definition-options.js';
export async function createAdapter(profile, password, onActivity, engine) {
  const activity = createQueryObserver(onActivity);
  const driver = await engine.open(profile, password, activity);
  const {
    db,
    execute,
    close,
    inTransaction,
    read = (operation) => operation(),
  } = driver;
  const records = async (sql, binds = [], limit = 10000) => {
    const result = await execute(sql, limit, binds, 'internal');
    return result.rows.map((row) =>
      Object.fromEntries(
        result.columns.map((c, i) => [c.name.toLowerCase(), row[i]]),
      ),
    );
  };
  const { currentSchema, schemas, objects } = engine.createCatalog(
    records,
    profile,
  );
  const custom = engine.customDetails?.(records, db, activity);
  async function details(
    object,
    view = ['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(object.type)
      ? 'structure'
      : 'definition',
    definitionOptions,
    catalog,
  ) {
    if (['triggers', 'indexes'].includes(view) && object.type !== 'TABLE')
      throw new Error(translate('cs', 'error.invalidObjectView'));
    const special = await custom?.special(object);
    if (special) return view === 'structure' ? { columns: [] } : special;
    const exists = custom
      ? await custom.exists(object)
      : (catalog ?? (await objects(object.schema))).some(
          (o) =>
            o.schema === object.schema &&
            o.name === object.name &&
            o.type === object.type,
        );
    if (!exists) throw new Error(translate('cs', 'error.objectGone'));
    if (view === 'triggers')
      return { triggers: await engine.tableTriggers(records, object) };
    if (view === 'indexes')
      return { indexes: await engine.tableIndexes(records, object) };
    if (view === 'structure') {
      const relational = ['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(
        object.type,
      );
      const data = relational
        ? await engine.structure(records, object)
        : { columns: [], comment: null };
      return { ...data, commentsSupported: engine.capabilities.comments };
    }
    if (custom) return custom.definition(object, definitionOptions);
    const definition =
      definitionOptions == null
        ? await engine.source(records, object)
        : await engine.generateDefinition(
            records,
            object,
            normalizeDefinitionOptions(definitionOptions),
          );
    return { definition };
  }
  const getSchemas = (all) => read(() => schemas(all));
  const getObjects = (...args) => read(() => objects(...args));
  const getMetadata = (...args) => read(() => details(...args));
  return {
    execute,
    close,
    disconnect: close,
    inTransaction,
    commit: () => execute('COMMIT'),
    rollback: () => execute('ROLLBACK'),
    getSchemas,
    getObjects,
    getMetadata,
    getDDL: async (object, options) =>
      (await getMetadata(object, 'definition', options)).definition,
    schemas: getSchemas,
    objects: getObjects,
    details: getMetadata,
    passwordWarning: driver.passwordWarning,
    interrupt: driver.interrupt,
    executeWithOutput: driver.executeWithOutput,
    exportKey: (table) => read(() => engine.exportKey(records, table)),
    exportRows:
      driver.exportRows ??
      (async (sql) => {
        if (inTransaction())
          throw new Error(translate('cs', 'export.transactionActive'));
        return execute(sql, Infinity, [], 'user', true);
      }),
    currentSchema: () => read(currentSchema),
    compare: (request) =>
      read(() =>
        compareObjects(engine.comparison, request, records, details, objects),
      ),
    monitor: (request) =>
      read(() => engine.browseSessions(request, records, driver.serverVersion)),
    objectAction() {
      throw new Error(translate('cs', 'explorer.blocked'));
    },
    utplsql() {
      throw new Error(translate('cs', 'error.utRequest'));
    },
    ...engine.extensions?.({
      profile,
      records,
      execute,
      db,
      activity,
      inTransaction,
    }),
  };
}
