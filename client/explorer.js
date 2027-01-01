import {
  objectKinds,
  hiddenTypes,
  engines,
} from '../shared/explorer-options.js';
export { objectKinds };
import { translate } from '../shared/i18n.js';
import { capabilities } from '../shared/database-engines.js';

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
export function mergeCatalogs(states, read = (state) => state, manualEngine) {
  const schemas = new Map();
  const sources = new Map();
  const counts = new Map();
  const seen = new Set();
  const emptyGroups = [];
  function addSchema(schema, state) {
    if (!schemas.has(schema)) schemas.set(schema, []);
    const accounts = schemas.get(schema);
    if (accounts.at(-1) !== state) accounts.push(state);
  }
  for (const state of states) {
    const target = read(state);
    if (!target) continue;
    if (manualEngine && target.schema) {
      const schema = target.schema;
      addSchema(schema, state);
      for (const type of Object.keys(objectKinds)) {
        if (engines(type).includes(manualEngine))
          emptyGroups.push({ schema, type });
      }
    }
    for (const object of target.objects ?? []) {
      const { schema, type, name } = object;
      addSchema(schema, state);
      const key = `${schema}\0${type}\0${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sources.set(object, state);
      counts.set(schema, (counts.get(schema) ?? 0) + 1);
    }
    for (const group of target.emptyGroups?.values() ?? []) {
      addSchema(group.schema, state);
      emptyGroups.push(group);
    }
  }
  return {
    schemas,
    counts,
    sources,
    objects: [...sources.keys()],
    emptyGroups,
  };
}

export function replaceObjectGroup(target, schema, type, rows) {
  const matches = (item) => item.schema === schema && item.type === type;
  // Older servers return the whole schema even with a type parameter.
  const fresh = rows.filter(matches);
  const previous = target.objects ?? [];
  const index = previous.findIndex(matches);
  const rest = previous.filter((item) => !matches(item));
  const split = index < 0 ? rest.length : index;
  target.objects = [...rest.slice(0, split), ...fresh, ...rest.slice(split)];
  // Keep the refresh control available after the last object disappears.
  const key = `${schema}\0${type}`;
  if (fresh.length) target.emptyGroups?.delete(key);
  else {
    target.emptyGroups ??= new Map();
    target.emptyGroups.set(key, { schema, type });
  }
}

import { adapters } from './adapters.js';

export function buildObjectTree(
  objects,
  {
    databaseType = '',
    search = '',
    locale = 'cs',
    emptyGroups = [],
    separatePackages = true,
    explorerTypes,
  } = {},
) {
  const term = search.trim().toLocaleLowerCase(locale);
  const matches = (text) =>
    !term || text.toLocaleLowerCase(locale).includes(term);
  const schemas = new Map();
  const joined = capabilities[databaseType]?.packages && !separatePackages;
  const packages = new Map();
  const pairs = new Map();
  const packageKey = (o) => o.schema + '\0' + o.name;
  if (joined) {
    for (const item of objects)
      if (item.type === 'PACKAGE') packages.set(packageKey(item), item);
    for (const item of objects) {
      if (item.type !== 'PACKAGE BODY') continue;
      const spec = packages.get(packageKey(item));
      if (spec) pairs.set(spec, item);
    }
  }
  const group = (schema, type) => {
    if (joined && type === 'PACKAGE BODY') type = 'PACKAGE';
    if (!schemas.has(schema)) schemas.set(schema, new Map());
    if (!schemas.get(schema).has(type)) schemas.get(schema).set(type, []);
    return schemas.get(schema).get(type);
  };
  for (const { schema, type } of emptyGroups) {
    const label = objectKinds[type]?.labelKey;
    if (matches(`${schema} ${type} ${label ? translate(locale, label) : ''}`))
      group(schema, type);
  }
  const defaults = adapters[databaseType]?.explorer?.defaultTypes;
  if (defaults) {
    for (const schema of new Set(objects.map((object) => object.schema))) {
      for (const type of defaults) {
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
      joined &&
      object.type === 'PACKAGE BODY' &&
      packages.has(packageKey(object))
    )
      continue;
    if (
      (pairs.has(object) &&
        matches(`PACKAGE BODY ${translate(locale, 'objects.package_body')}`)) ||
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
            : '') +
          ' ' +
          (object.label ?? '') +
          ' ' +
          (object.hint ?? ''),
      )
    ) {
      group(object.schema, object.type).push(object);
    }
  }
  const order = explorerTypes?.order ?? Object.keys(objectKinds);
  const hidden = hiddenTypes(explorerTypes, !joined);
  const rank = (type) =>
    order.includes(type) ? order.indexOf(type) : order.length;
  return [...schemas]
    .map(([name, groups]) => ({
      name,
      groups: [...groups]
        .filter(([type]) => !hidden.has(type))
        .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
        .map(([type, items]) => ({
          type,
          ...(joined && type === 'PACKAGE' ? { pairs } : {}),
          items: items.sort(
            (a, b) =>
              (a.label ?? a.name).localeCompare(b.label ?? b.name, locale) ||
              (b.hint ?? '').localeCompare(a.hint ?? ''),
          ),
        })),
    }))
    .filter((schema) => schema.groups.length);
}
