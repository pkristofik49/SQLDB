import {
  computed,
  onBeforeUnmount,
  ref,
  watch,
  markRaw,
  shallowReactive,
} from 'vue';
import { projectAccountLabel } from './connection-tree';
import { selectedScope } from './comparison-results';
import {
  compareText,
  comparisonOptions,
  comparisonPreferences,
  comparisonSchema,
  combinePackages,
  packageTypes,
  displayText,
  matchObjects,
  engines,
  relations,
} from './comparison';
import { t } from './preferences';
import { supportsMigration } from './migrations';
import { adapterFor } from './adapters.js';

export const sides = ['source', 'target'];
export const states = [
  'different',
  'missingTarget',
  'missingSource',
  'failed',
  'equal',
  'both',
];

function rememberPreferences(ui, engine) {
  const key = 'sqldb-compare:' + engine;
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(key));
  } catch {}
  if (saved) {
    const prefs = comparisonPreferences(engine, saved);
    // Opening a package from Explorer must not turn it into a table when
    // the previous schema comparison was limited to column structure.
    if (
      ui.single &&
      (prefs.mode === 'names' ||
        (prefs.mode === 'structure' && !relations.includes(ui.type)))
    )
      prefs.mode = 'definition';
    Object.assign(ui, prefs);
  }
  watch(
    () => comparisonPreferences(engine, ui),
    (prefs) => {
      try {
        localStorage.setItem(key, JSON.stringify(prefs));
      } catch {}
    },
  );
}

export function useComparison(props, emit) {
  const ui = props.settings;
  rememberPreferences(ui, props.engine);
  const connections = computed(() =>
    props.states.filter((s) => s.sessionId && s.profile.type === props.engine),
  );
  const find = (session) =>
    connections.value.find((s) => s.sessionId === session);
  if (!ui.target.session) {
    ui.target.session =
      connections.value.find((s) => s.sessionId !== ui.source.session)
        ?.sessionId ?? ui.source.session;
  }
  const options = computed(() =>
    engines[props.engine].filter(
      (type) => ui.mode !== 'structure' || relations.includes(type),
    ),
  );
  const schemas = ref({});
  const listing = ref('');
  let failedListing = '';
  const suggestions = ref({});
  const error = ref('');
  const loading = ref(false);
  watch(loading, (value) => (ui.loading = value));
  const progress = ref(null);
  const detail = ref(null);
  const checked = shallowReactive(new Set());
  const partial = computed(
    () => checked.size > 0 && checked.size < ui.report?.rows.length,
  );
  const cancelled = ref(false);
  let closed = false;
  onBeforeUnmount(() => {
    closed = true;
    cancelled.value = true;
  });
  const blocked = computed(() =>
    sides.some((key) => {
      const s = find(ui[key].session);
      return !s || props.busy(s.profile.id);
    }),
  );
  function ensureActive() {
    if (closed || cancelled.value) throw new Error(t('compare.stopped'));
  }
  async function request(session, url, body) {
    ensureActive();
    const state = find(session);
    if (!state) throw new Error(t('compare.disconnected'));
    if (props.busy(state.profile.id)) throw new Error(t('error.busy'));
    state.comparing = true;
    try {
      const result = await state.request(
        url,
        body ? { method: 'POST', body } : undefined,
      );
      ensureActive();
      if (state.sessionId !== session) throw new Error(t('error.expired'));
      return result;
    } catch (cause) {
      if (cause.status === 410) emit('expired', session);
      throw cause;
    } finally {
      state.comparing = false;
    }
  }
  async function run(task) {
    if (loading.value) return;
    loading.value = true;
    cancelled.value = false;
    error.value = '';
    failedListing = '';
    try {
      await task();
    } catch (cause) {
      error.value = cause.message;
      failedListing = listing.value;
    } finally {
      loading.value = false;
      progress.value = null;
    }
  }
  const catalog = ({ session, schema }, type) => {
    const params = new URLSearchParams({ schema });
    if (type) params.set('type', type);
    return request(session, 'objects?' + params);
  };
  function schemaOptions({ session, schema }) {
    const names = schemas.value[session] ?? [];
    return schema && !names.includes(schema) ? [schema, ...names] : names;
  }
  async function listSchemas(id) {
    if (
      !adapterFor(props.engine).engine.capabilities.schemas ||
      schemas.value[id] ||
      loading.value
    )
      return;
    listing.value = id;
    try {
      await run(async () => {
        const names = await request(id, 'schemas?includeCurrent=1');
        const own = comparisonSchema(find(id));
        if (own && !names.includes(own)) names.unshift(own);
        schemas.value[id] = names;
      });
    } finally {
      listing.value = '';
    }
  }
  function choices() {
    if (!options.value.includes(ui.type)) ui.type = 'TABLE';
    for (const key of sides) {
      const side = ui[key];
      const state = find(side.session);
      if (state && !side.schema) side.schema = comparisonSchema(state);
    }
    suggestions.value = {};
    if (!ui.single || blocked.value) return;
    return run(async () => {
      for (const key of sides) {
        const side = ui[key];
        if (!side.schema) continue;
        const rows = await catalog(side, ui.type);
        suggestions.value[key] = rows.map((row) => row.name);
      }
    });
  }
  if (!ui.report) choices();
  watch(blocked, (busy) => {
    if (
      !busy &&
      !loading.value &&
      !ui.report &&
      !error.value &&
      ui.single &&
      !suggestions.value.source
    )
      choices();
  });

  async function fetchBatch(config, batch, key) {
    const { session, schema } = config[key];
    const objects = batch.map((row) => row[key]);
    if (batch[0].mergedPackage) {
      for (const type of packageTypes) {
        const rows = objects
          .filter((o) => o.parts[type])
          .map((o) => ({ type, [key]: o.parts[type] }));
        if (rows.length) await fetchBatch(config, rows, key);
      }
      for (const object of objects) {
        const parts = packageTypes.map((t) => object.parts[t]).filter(Boolean);
        const failure = parts.find((part) => part.error);
        if (failure) object.error = failure.type + ' · ' + failure.error;
        else
          object.text = parts.map((part) => part.text.trimEnd()).join('\n/\n');
      }
      return;
    }
    const data = await request(session, 'compare', {
      schema,
      type: batch[0].type,
      names: objects.map((o) => o.name),
      mode: config.mode === 'structure' ? 'structure' : 'definition',
      options: {
        includeStorage: !config.ignoreStorage,
        includeComments: config.includeComments,
        includeConstraints: config.includeConstraints,
        ignoreSchema: config.ignoreSchema,
        sequence: config.mode === 'definition' ? config.sequence : undefined,
      },
    });
    const format = config.formatBefore
      ? (await import('./format-statement')).formatForComparison
      : null;
    objects.forEach((object, i) => {
      if (data[i].error) object.error = data[i].error;
      else {
        const text = displayText(data[i], config, batch[0].type, schema);
        // Keep the original metadata for SQL previews. The diff may omit
        // physical clauses or contain formatted, non-executable text.
        if (supportsMigration(batch[0].type, config.engine))
          object.metadata = data[i];
        object.text = format ? format(text) : text;
        if (object.text == null) object.error = t('compare.formatError');
      }
    });
  }
  async function inspect(row) {
    await run(async () => {
      for (const side of sides) {
        if (row[side] && row[side].text == null && !row[side].error)
          await fetchBatch(ui.report.config, [row], side);
      }
      detail.value = row;
    });
  }

  function compare() {
    return run(async () => {
      const config = {
        ...comparisonOptions(ui, props.engine),
        sequence: { ...ui.sequence },
        engine: props.engine,
        report: null,
      };
      for (const key of sides) {
        const state = find(ui[key].session);
        if (!state) throw new Error(t('compare.disconnected'));
        config[key] = {
          ...ui[key],
          label: projectAccountLabel(state.profile),
        };
      }
      const previous = ui.report?.rows;
      const scope = partial.value ? selectedScope(previous, checked) : null;
      const selected = scope
        ? [...new Set([...checked].map((row) => row.type))]
        : ui.single
          ? [ui.type]
          : options.value.filter((type) => ui.types.includes(type));
      const kinds = new Set(selected);
      if (
        combinePackages(config) &&
        packageTypes.some((type) => kinds.has(type))
      ) {
        for (const type of packageTypes) kinds.add(type);
      }
      async function loadObjects(side) {
        if (!scope && kinds.size > 1) return catalog(side);
        const items = [];
        for (const type of kinds) {
          for (const object of await catalog(side, type))
            if (object.type === type) items.push(object);
        }
        return items;
      }
      const source = await loadObjects(config.source);
      const same =
        config.source.session === config.target.session &&
        config.source.schema === config.target.schema;
      const target = same ? source : await loadObjects(config.target);
      const matched = matchObjects(source, target, config);
      const rules = adapterFor(config.engine).comparison;
      const candidates = scope ? scope.candidates(matched) : matched;
      const pairs = rules.matchSystemIndexes
        ? await rules.matchSystemIndexes(candidates, config, request)
        : candidates;
      const rows = scope ? pairs.filter(scope.includes) : pairs;
      if (!rows.length && !previous) throw new Error(t('compare.noObjects'));
      const pending = [];
      for (const row of rows) {
        if (row.status) continue;
        if (!row.source) row.status = 'missingSource';
        else if (!row.target) row.status = 'missingTarget';
        else if (ui.mode === 'names') {
          const differs =
            row.mergedPackage &&
            packageTypes.some(
              (type) => !!row.source.parts[type] !== !!row.target.parts[type],
            );
          row.status = differs ? 'different' : 'both';
        } else pending.push(row);
      }
      const total = pending.length;
      const size = rules.batchSize ?? 20;
      for (let i = 0; i < total;) {
        const type = pending[i].type;
        // Structural matches can put another run of indexes after tables.
        // Consume only the contiguous part so no intervening row is skipped.
        let end = i + 1;
        while (end < i + size && pending[end]?.type === type) end++;
        const batch = pending.slice(i, end);
        progress.value = { type, done: i, total };
        for (const key of sides) await fetchBatch(config, batch, key);
        for (const row of batch) {
          const { source, target } = row;
          row.status =
            source.error || target.error
              ? 'failed'
              : compareText(
                    target.text,
                    source.text,
                    rules.indexOptions?.(row, config) ?? config,
                    row.type,
                  )
                ? 'equal'
                : 'different';
          if (row.status !== 'different') {
            delete source.metadata;
            delete target.metadata;
          }
        }
        i = end;
      }
      ensureActive();
      if (scope) {
        for (const row of previous) if (!checked.has(row)) rows.push(row);
      }
      rows.sort((a, b) => states.indexOf(a.status) - states.indexOf(b.status));
      ui.report = markRaw({ rows, config });
      checked.clear();
      if (scope) {
        if (
          !['all', 'changes'].includes(ui.filter) &&
          !rows.some((row) => row.status === ui.filter)
        )
          ui.filter = 'all';
        return;
      }
      ui.search = '';
      ui.filter = config.single || ui.mode === 'names' ? 'all' : 'changes';
    });
  }
  function edit() {
    if (failedListing && !ui.report) return listSchemas(failedListing);
    error.value = '';
    checked.clear();
    ui.report = null;
    schemas.value = {};
    choices();
  }
  return {
    connections,
    listing,
    listSchemas,
    schemaOptions,
    suggestions,
    options,
    choices,
    blocked,
    loading,
    error,
    compare,
    checked,
    partial,
    progress,
    cancelled,
    detail,
    inspect,
    edit,
  };
}
