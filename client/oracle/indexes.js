import { tokenize } from '../sql-statements.js';

// Mask just the identifier in CREATE [UNIQUE | BITMAP] INDEX owner.name.
// A table, column or literal containing the same text must still compare.
export function indexNameEnd(text) {
  const tokens = tokenize(text, 'oracle');
  const word = (i) => tokens[i]?.word;
  if (word(0) !== 'CREATE') return null;
  let i = ['UNIQUE', 'BITMAP'].includes(word(1)) ? 2 : 1;
  if (word(i++) !== 'INDEX') return null;
  if (word(i + 1) === '.') i += 2;
  return word(i + 1) === 'ON' ? tokens[i].end : null;
}

export function indexOptions(row, config) {
  return row.systemIndex ? { ...config, maskIndexName: true } : config;
}

function signature(index, schema) {
  const owner = index.owner === schema ? null : index.owner;
  return JSON.stringify([
    owner,
    index.table,
    index.kind,
    index.unique,
    index.partitioned,
    index.visibility,
    index.columns,
  ]);
}

function needsDdl(index, config) {
  return (
    !config.ignoreStorage ||
    (!config.ignoreSchema && config.source.schema !== config.target.schema) ||
    index.partitioned !== 'NO' ||
    !['NORMAL', 'BITMAP', 'LOB'].includes(index.kind)
  );
}

// A numbered name may refer to a completely unrelated table on the other
// instance. Split name matches first, then consume each physical index once.
export function pairSystemIndexes(rows, catalogs, config) {
  const indexes = {};
  for (const side of ['source', 'target'])
    indexes[side] = new Map(catalogs[side].map((item) => [item.name, item]));

  const result = [];
  const buckets = new Map();
  for (const row of rows) {
    if (row.type !== 'INDEX') {
      result.push(row);
      continue;
    }
    const source = indexes.source.get(row.source?.name);
    const target = indexes.target.get(row.target?.name);
    if (config.single) {
      if (source && target) row.systemIndex = true;
      result.push(row);
      continue;
    }
    if (!source && !target) {
      result.push(row);
      continue;
    }
    for (const side of ['source', 'target']) {
      const object = row[side];
      if (!object) continue;
      const index = indexes[side].get(object.name);
      if (!index || !index.table || !index.columns.length) {
        result.push({ type: 'INDEX', [side]: object, systemIndex: !!index });
        continue;
      }
      const key = signature(index, config[side].schema);
      if (!buckets.has(key))
        buckets.set(key, { source: [], target: [], index });
      buckets.get(key)[side].push(object);
    }
  }
  for (const { source, target, index } of buckets.values()) {
    for (let i = 0; i < Math.max(source.length, target.length); i++) {
      const row = {
        type: 'INDEX',
        source: source[i],
        target: target[i],
        systemIndex: true,
      };
      // For simple keys all compared attributes are already in the catalog.
      // Load their original DDL only when the user opens a matching row.
      if (row.source && row.target && !needsDdl(index, config))
        row.status = 'equal';
      result.push(row);
    }
  }
  return result;
}

export async function matchSystemIndexes(rows, config, request) {
  if (
    config.engine !== 'oracle' ||
    config.mode !== 'definition' ||
    !config.ignoreSysIndexNames
  )
    return rows;
  const catalogs = {};
  for (const side of ['source', 'target']) {
    const { session, schema } = config[side];
    const required = rows.some(
      (row) => row.type === 'INDEX' && row[side]?.name.startsWith('SYS_'),
    );
    if (!required) catalogs[side] = [];
    else if (
      side === 'target' &&
      session === config.source.session &&
      schema === config.source.schema &&
      catalogs.source.length
    )
      catalogs[side] = catalogs.source;
    else
      catalogs[side] = await request(session, 'compare', {
        mode: 'systemIndexKeys',
        type: 'INDEX',
        schema,
      });
  }
  if (!catalogs.source.length && !catalogs.target.length) return rows;
  return pairSystemIndexes(rows, catalogs, config);
}
