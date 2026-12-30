import { translate } from '../shared/i18n.js';

export const createSchemaBrowser = () => ({
  open: false,
  schemas: null,
  loading: false,
  error: '',
  entries: Object.create(null),
});
export const schemaBrowserBusy = (cache) =>
  !!cache &&
  (cache.loading ||
    Object.values(cache.entries).some((entry) => entry.loading));

// Keep session references separate from the object sent to the server.
export function mergeCatalogs(states, read = (state) => state.objects) {
  const schemas = new Map();
  const sources = new Map();
  const seen = new Set();
  for (const state of states) {
    for (const object of read(state) ?? []) {
      const { schema, type, name } = object;
      const key = `${schema}\0${type}\0${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!schemas.has(schema)) schemas.set(schema, state);
      sources.set(object, state);
    }
  }
  return { schemas, sources, objects: [...sources.keys()] };
}

export const objectKinds = {
  TABLE: { labelKey: 'objects.table', icon: 'Table2' },
  VIEW: { labelKey: 'objects.view', icon: 'Eye' },
  'MATERIALIZED VIEW': { labelKey: 'objects.materialized_view', icon: 'Eye' },
  TRIGGER: { labelKey: 'objects.trigger', icon: 'Zap' },
  INDEX: { labelKey: 'objects.index', icon: 'KeyRound' },
  SEQUENCE: { labelKey: 'objects.sequence', icon: 'ListTree' },
  SYNONYM: { labelKey: 'objects.synonym', icon: 'ArrowUpRight' },
  PACKAGE: { labelKey: 'objects.package', icon: 'Layers' },
  'PACKAGE BODY': { labelKey: 'objects.package_body', icon: 'Layers' },
  PROCEDURE: { labelKey: 'objects.procedure', icon: 'Code2' },
  FUNCTION: { labelKey: 'objects.function', icon: 'Braces' },
  TYPE: { labelKey: 'objects.type', icon: 'Braces' },
  'TYPE BODY': { labelKey: 'objects.type_body', icon: 'Braces' },
  'DATABASE LINK': { labelKey: 'objects.database_link', icon: 'Plug' },
  DIRECTORY: { labelKey: 'objects.directory', icon: 'FolderOpen' },
  'JAVA SOURCE': { labelKey: 'objects.java_source', icon: 'FileCode2' },
  'JAVA CLASS': { labelKey: 'objects.java_class', icon: 'FileCode2' },
  'JAVA RESOURCE': { labelKey: 'objects.java_resource', icon: 'FileCode2' },
  LIBRARY: { labelKey: 'objects.library', icon: 'BookOpen' },
  JOB: { labelKey: 'objects.job', icon: 'Clock3' },
  PROGRAM: { labelKey: 'objects.program', icon: 'Code2' },
  SCHEDULE: { labelKey: 'objects.schedule', icon: 'Clock3' },
};
const defaultOracleTypes = [
  'TABLE',
  'VIEW',
  'MATERIALIZED VIEW',
  'TRIGGER',
  'INDEX',
  'SEQUENCE',
  'SYNONYM',
  'PACKAGE',
  'PACKAGE BODY',
  'PROCEDURE',
  'FUNCTION',
  'TYPE',
  'TYPE BODY',
];

export function buildObjectTree(
  objects,
  { databaseType = '', search = '', locale = 'cs' } = {},
) {
  const term = search.trim().toLocaleLowerCase(locale);
  const matches = (text) =>
    !term || text.toLocaleLowerCase(locale).includes(term);
  const schemas = new Map();
  const group = (schema, type) => {
    if (!schemas.has(schema)) schemas.set(schema, new Map());
    if (!schemas.get(schema).has(type)) schemas.get(schema).set(type, []);
    return schemas.get(schema).get(type);
  };
  if (databaseType === 'oracle') {
    for (const schema of new Set(objects.map((object) => object.schema))) {
      for (const type of defaultOracleTypes) {
        if (
          matches(
            '' +
              schema +
              ' ' +
              type +
              ' ' +
              translate(locale, objectKinds[type].labelKey),
          )
        )
          group(schema, type);
      }
    }
  }
  for (const object of objects) {
    if (
      matches(
        '' +
          object.schema +
          '.' +
          object.name +
          ' ' +
          object.type +
          ' ' +
          (objectKinds[object.type]
            ? translate(locale, objectKinds[object.type].labelKey)
            : ''),
      )
    ) {
      group(object.schema, object.type).push(object);
    }
  }
  const order = Object.keys(objectKinds);
  const rank = (type) =>
    order.includes(type) ? order.indexOf(type) : order.length;
  return [...schemas].map(([name, groups]) => ({
    name,
    groups: [...groups]
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([type, items]) => ({
        type,
        items: items.sort((a, b) => a.name.localeCompare(b.name, locale)),
      })),
  }));
}
