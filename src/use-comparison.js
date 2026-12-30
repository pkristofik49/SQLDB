import { computed, onBeforeUnmount, ref, watch, markRaw } from 'vue';
import { projectAccountLabel } from './connection-tree';
import {
  compareText,
  comparisonOptions,
  comparisonPreferences,
  displayText,
  matchObjects,
  engines,
  relations,
} from './comparison';
import { t } from './preferences';
import { supportsMigration } from './migrations';
import { indexOptions, matchSystemIndexes } from './oracle-indexes';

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
  const suggestions = ref({});
  const error = ref('');
  const loading = ref(false);
  watch(loading, (value) => (ui.loading = value));
  const progress = ref(null);
  const detail = ref(null);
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
    try {
      await task();
    } catch (cause) {
      error.value = cause.message;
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
  async function loadChoices() {
    for (const key of sides) {
      const side = ui[key];
      const id = side.session;
      const state = find(id);
      if (!state) continue;
      const names = (schemas.value[id] ??=
        props.engine === 'sqlite'
          ? ['main']
          : await request(id, 'schemas?includeCurrent=1'));
      if (!names.includes(side.schema)) {
        const profile = state.profile;
        const own =
          state.objects[0]?.schema ??
          (props.engine === 'postgres'
            ? 'public'
            : (profile.proxySchema || profile.username)?.toUpperCase());
        const preferred =
          key === 'target' && ui.source.session === id ? '' : own;
        side.schema = names.includes(preferred) ? preferred : '';
        if (!side.schema && names.length === 1) side.schema = names[0];
      }
      suggestions.value[key] = [];
      if (ui.single && side.schema) {
        const rows = await catalog(side, ui.type);
        suggestions.value[key] = rows.map((row) => row.name);
      }
    }
  }
  function choices() {
    if (!options.value.includes(ui.type)) ui.type = 'TABLE';
    return run(loadChoices);
  }
  if (!ui.report && !blocked.value) choices();
  watch(blocked, (busy) => {
    if (
      !busy &&
      !loading.value &&
      !ui.report &&
      !error.value &&
      sides.some((key) => !schemas.value[ui[key].session])
    )
      choices();
  });

  async function fetchBatch(config, batch, key) {
    const { session, schema } = config[key];
    const objects = batch.map((row) => row[key]);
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
      const selected = options.value.filter((type) => ui.types.includes(type));
      const type = ui.single
        ? ui.type
        : selected.length === 1
          ? selected[0]
          : undefined;
      const source = await catalog(config.source, type);
      const same =
        config.source.session === config.target.session &&
        config.source.schema === config.target.schema;
      const target = same ? source : await catalog(config.target, type);
      const rows = await matchSystemIndexes(
        matchObjects(source, target, config),
        config,
        request,
      );
      if (!rows.length) throw new Error(t('compare.noObjects'));
      const pending = [];
      for (const row of rows) {
        if (row.status) continue;
        if (!row.source) row.status = 'missingSource';
        else if (!row.target) row.status = 'missingTarget';
        else if (ui.mode === 'names') row.status = 'both';
        else pending.push(row);
      }
      const total = pending.length;
      const size = props.engine === 'oracle' ? 8 : 20;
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
                    indexOptions(row, config),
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
      rows.sort((a, b) => states.indexOf(a.status) - states.indexOf(b.status));
      ui.report = markRaw({ rows, config });
      ui.search = '';
      ui.filter = config.single || ui.mode === 'names' ? 'all' : 'changes';
    });
  }
  function edit() {
    ui.report = null;
    schemas.value = {};
    choices();
  }
  return {
    connections,
    schemas,
    suggestions,
    options,
    choices,
    blocked,
    loading,
    error,
    compare,
    progress,
    cancelled,
    detail,
    inspect,
    edit,
  };
}
