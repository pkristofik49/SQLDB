<script setup>
import {
  ref,
  computed,
  shallowRef,
  watch,
  onBeforeUnmount,
  onMounted,
} from 'vue';
import { t, locale, messageText, formatSessionSql } from '../preferences';
import { connectedSessionFilter, isOracleInternal } from '../session-filters';
import Icon from './AppIcon.vue';
import SqlCode from './SqlCode.vue';
import SessionGrid from './SessionGrid.vue';
import SessionColumns from './SessionColumns.vue';
import SqlStats from './SqlStats.vue';
import KillSessionDialog from './KillSessionDialog.vue';
import { useSessionColumns } from '../session-columns';
import SessionPlan from './SessionPlan.vue';
import WorkspaceSplitter from './WorkspaceSplitter.vue';
import '../session-browser.css';

const props = defineProps({
  settings: Object,
  state: Object,
  states: Array,
  blocked: Boolean,
});
const emit = defineEmits(['expired', 'notify']);
const ui = props.settings;
const state = props.state;
const engine = state.profile.type;
const local = engine === 'sqlite';
const oracle = engine === 'oracle';
const groupOptions = oracle
  ? ['program', 'username', 'schemaname']
  : ['program', 'username'];
const views = local
  ? ['sessions']
  : oracle
    ? ['sessions', 'locks', 'undo', 'waits']
    : ['sessions', 'locks', 'waits'];
const details = local
  ? ['sessions', 'statement', 'access']
  : oracle
    ? [
        'sessions',
        'process',
        'io',
        'waits',
        'statement',
        'plan',
        'previous',
        'cursors',
        'access',
        'locks',
        'undo',
        'longops',
        'statistics',
      ]
    : ['sessions', 'process', 'waits', 'statement', 'locks'];
const rows = shallowRef([]);
const configuring = ref(false);
const sqlId = ref('');
const commands = ref('');
const { available, layout, columns, save } = useSessionColumns(
  engine,
  ui,
  rows,
);
const detailRows = shallowRef([]);
const selected = shallowRef(null);
const loading = ref(false);
const truncated = ref(false);
const detailTruncated = ref(false);
const error = ref('');
const detailError = ref('');
const updated = ref(null);
const pane = ref(null);
const grid = ref(null);
const groupLabel = computed(() =>
  t(grid.value?.allClosed ? 'monitor.expand' : 'monitor.collapse'),
);
const height = ref(400);
const localStates = new WeakMap();
const connectedFilter = computed(() =>
  connectedSessionFilter(state.profile, props.states, ui),
);
const visible = computed(() => {
  const term = ui.search.trim().toLowerCase();
  const connected = connectedFilter.value;
  return rows.value.filter((row) => {
    if (ui.activeOnly && String(row.status).toLowerCase() !== 'active')
      return false;
    if (oracle && ui.hideInternal && isOracleInternal(row)) return false;
    if (connected && !connected(row)) return false;
    return (
      !term ||
      Object.values(row).some(
        (value) => value != null && String(value).toLowerCase().includes(term),
      )
    );
  });
});
function key(row) {
  return local
    ? localStates.get(row).sessionId
    : JSON.stringify([row.sid, row.serial_no]);
}
function checkRows(list, checked) {
  for (const row of list) {
    if (checked) ui.checked.add(key(row));
    else ui.checked.delete(key(row));
  }
}
function showCommands() {
  commands.value = rows.value
    .filter((row) => ui.checked.has(key(row)))
    .map(({ sid, serial_no }) => `exec db_kill_session(${sid},${serial_no});`)
    .join('\n');
}
function select(row) {
  ui.selected = row ? key(row) : '';
  selected.value = row;
}
function restoreSelection() {
  const list = visible.value;
  select(list.find((row) => key(row) === ui.selected) ?? list[0] ?? null);
}
function label(view) {
  if (local && view === 'access') return t('monitor.files');
  if (local && view === 'statement') return t('monitor.previous');
  return t(`monitor.${view}`);
}
function describe(cause) {
  const text = messageText(cause.message);
  return /ORA-00942|ORA-01031|permission denied/i.test(text)
    ? t('monitor.privileges') + ' ' + text
    : text;
}
function localRows() {
  return props.states
    .filter(
      (s) =>
        s.sessionId &&
        s.profile.type === 'sqlite' &&
        s.profile.filename === state.profile.filename,
    )
    .map((s) => {
      const row = {
        username: s.profile.name,
        status: t('monitor.connected'),
        program: 'SQLDB',
        mode: t(
          s.profile.readOnly ? 'connection.readOnly' : 'monitor.readwrite',
        ),
        database: s.profile.filename,
      };
      localStates.set(row, s);
      return row;
    });
}
function request(target, view, session) {
  return target.request('monitor', { method: 'POST', body: { view, session } });
}
async function fetchDetail(target, row, view) {
  if (view === 'sessions' && ui.view === 'sessions') return { rows: [row] };
  if (local && view === 'statement') {
    const { entries } = await target.request(
      'activity/history?source=user&limit=1',
    );
    return { rows: [{ statement_text: entries[0]?.sql }] };
  }
  if (!local && row.serial_no == null) throw new Error(t('monitor.restricted'));
  const session = local
    ? undefined
    : {
        sid: row.sid,
        serial_no: row.serial_no,
      };
  return request(target, view, session);
}

let closed = false;
let pending = '';
let revision = 0;
function schedule(all = false) {
  revision++;
  if (all || pending === 'all') pending = 'all';
  else pending = 'detail';
  detailError.value = '';
  detailRows.value = [];
  detailTruncated.value = false;
  load();
}
async function load() {
  if (closed || !pending || loading.value || props.blocked) return;
  const all = pending === 'all';
  pending = '';
  const token = revision;
  const current = () => !closed && token === revision;
  loading.value = true;
  let target = state;
  let reserved = false;
  let session = state.sessionId;
  let detail = false;
  try {
    if (all) {
      error.value = '';
      if (!local) {
        reserved = true;
        state.monitoring = true;
      }
      const requestedView = ui.view;
      const result = local
        ? { rows: localRows() }
        : await request(state, ui.view);
      if (closed || session !== state.sessionId || requestedView !== ui.view)
        return;
      rows.value = result.rows;
      if (ui.view === 'sessions' && ui.checked.size) {
        const live = new Set(rows.value.map(key));
        for (const id of ui.checked) if (!live.has(id)) ui.checked.delete(id);
      }
      truncated.value = !!result.truncated;
      updated.value = new Date();
      restoreSelection();
    }
    const row = selected.value;
    if (!current() || !ui.details || !row) return;
    detail = true;
    if (local) target = localStates.get(row);
    session = target.sessionId;
    if (!session) return schedule(true);
    if (!reserved && (!local || ui.detail === 'access')) {
      if (target.monitoring) throw new Error(t('error.busy'));
      reserved = true;
      target.monitoring = true;
    }
    const result = await fetchDetail(target, row, ui.detail);
    if (current() && session === target.sessionId) {
      detailRows.value = result.rows;
      detailTruncated.value = !!result.truncated;
    }
  } catch (cause) {
    if (cause.status === 410) emit('expired', session);
    if (!current()) return;
    if (detail) detailError.value = describe(cause);
    else {
      rows.value = [];
      selected.value = null;
      error.value = describe(cause);
    }
  } finally {
    if (reserved) target.monitoring = false;
    loading.value = false;
    if (pending) queueMicrotask(load);
  }
}
function choose(row) {
  if (selected.value === row) return;
  select(row);
  schedule();
}

watch(() => props.blocked, load);
watch(
  () => ui.view,
  () => {
    rows.value = [];
    selected.value = null;
    schedule(true);
  },
);
watch(
  () => [ui.detail, ui.details],
  () => schedule(),
);
watch(
  () => [ui.search, ui.activeOnly, ui.hideInternal, connectedFilter.value],
  () => {
    const before = selected.value;
    restoreSelection();
    if (selected.value !== before) schedule();
  },
);
if (local)
  watch([locale, () => props.states.map((s) => s.sessionId)], () =>
    schedule(true),
  );
function interval() {
  return Math.min(3600, Math.max(5, Math.round(Number(ui.seconds) || 120)));
}
watch(
  () => [ui.auto, ui.seconds],
  (_, before, cleanup) => {
    if (!ui.auto) return;
    const timer = setInterval(() => {
      if (
        !document.hidden &&
        !loading.value &&
        !props.blocked &&
        !configuring.value &&
        !commands.value &&
        !sqlId.value
      )
        schedule(true);
    }, interval() * 1000);
    cleanup(() => clearInterval(timer));
  },
  { immediate: true },
);
let observer;
onMounted(() => {
  observer = new ResizeObserver(() => (height.value = pane.value.clientHeight));
  observer.observe(pane.value);
  schedule(true);
});
onBeforeUnmount(() => {
  closed = true;
  observer?.disconnect();
});
const sql = computed(() => detailRows.value[0]?.statement_text);
const formatted = shallowRef(null);
const formatting = ref(false);
const shownSql = computed(() =>
  formatSessionSql.value && formatted.value?.source === sql.value
    ? formatted.value?.text
    : sql.value,
);
watch([sql, formatSessionSql], async ([source, enabled], _, cleanup) => {
  formatting.value = false;
  if (!source || !enabled || formatted.value?.source === source) return;
  let cancelled = false;
  cleanup(() => {
    cancelled = true;
  });
  formatting.value = true;
  try {
    const { formatStatement } = await import('../format-statement');
    if (!cancelled)
      formatted.value = { source, text: formatStatement(source, engine) };
  } catch {
    if (cancelled) return;
    formatted.value = { source, text: source };
    emit('notify', 'monitor.formatError');
  } finally {
    if (!cancelled) formatting.value = false;
  }
});
async function copySql() {
  try {
    await navigator.clipboard.writeText(shownSql.value);
    emit('notify', 'monitor.copied');
  } catch {
    emit('notify', 'explorer.copyUnavailable');
  }
}
</script>

<template>
  <section class="session-browser panel">
    <div class="monitor-toolbar">
      <button
        class="button secondary compact"
        :disabled="loading || blocked"
        @click="schedule(true)"
        :title="t('monitor.refresh')"
        :aria-label="t('monitor.refresh')"
      >
        <Icon
          name="RefreshCw"
          :size="14"
          :class="{ spinning: loading }"
        />
      </button>
      <label
        ><input
          type="checkbox"
          v-model="ui.auto"
        />{{ t('monitor.auto') }}</label
      >
      <label
        ><input
          type="number"
          v-model.number="ui.seconds"
          min="5"
          max="3600"
          :aria-label="t('monitor.seconds')"
          @change="ui.seconds = interval()"
        />s</label
      >
      <label
        ><input
          type="checkbox"
          v-model="ui.details"
        />{{ t('monitor.details') }}</label
      >
      <span
        class="monitor-updated"
        role="status"
      >
        {{
          loading
            ? t('monitor.loading')
            : blocked
              ? t('monitor.waiting')
              : updated
                ? t('monitor.updated', {
                    time: updated.toLocaleTimeString(locale),
                  })
                : ''
        }}
      </span>
    </div>
    <div class="monitor-controls">
      <div class="monitor-tabs">
        <button
          v-for="view in views"
          :key="view"
          :aria-pressed="ui.view === view"
          @click="ui.view = view"
        >
          {{ label(view) }}
        </button>
      </div>
      <span
        class="monitor-count"
        :title="t('monitor.count')"
        >{{ visible.length }} / {{ rows.length }}</span
      >
      <button
        v-if="ui.view === 'sessions' && ui.checked.size"
        class="monitor-selected"
        @click="ui.checked.clear()"
        :title="t('monitor.clearSelection')"
      >
        {{ t('monitor.checked', { count: ui.checked.size }) }}
        <Icon
          name="X"
          :size="12"
        />
      </button>
      <div class="monitor-search">
        <input
          type="search"
          v-model="ui.search"
          :placeholder="t('monitor.search')"
          :aria-label="t('monitor.search')"
        />
        <button
          class="icon-button"
          :title="t('monitor.columns')"
          :aria-label="t('monitor.columns')"
          :disabled="!available.length"
          @click="configuring = true"
        >
          <Icon
            name="Settings2"
            :size="16"
          />
        </button>
      </div>
      <div
        v-if="!local"
        class="monitor-filters"
      >
        <div class="monitor-pair">
          <label
            ><input
              type="checkbox"
              v-model="ui.grouped"
            />
            {{ t('monitor.groupBy') }}</label
          >
          <select
            v-model="ui.groupBy"
            :aria-label="t('monitor.groupField')"
          >
            <option
              v-for="field in groupOptions"
              :value="field"
              :key="field"
            >
              {{ t(`monitor.${field}`) }}
            </option>
          </select>
          <button
            v-if="ui.grouped && visible.length"
            class="icon-button"
            :aria-label="groupLabel"
            :title="groupLabel"
            @click="grid.toggleAll()"
          >
            <Icon
              :name="grid?.allClosed ? 'ChevronDown' : 'ChevronUp'"
              :size="14"
            />
          </button>
        </div>
        <label
          ><input
            type="checkbox"
            v-model="ui.activeOnly"
          />{{ t('monitor.activeOnly') }}</label
        >
        <label v-if="oracle"
          ><input
            type="checkbox"
            v-model="ui.hideInternal"
          />{{ t('monitor.hideInternal') }}</label
        >
        <div class="monitor-pair">
          <label
            ><input
              type="checkbox"
              v-model="ui.connectedOnly"
            />
            {{ t('monitor.onlyConnected') }}</label
          >
          <select
            v-if="oracle"
            v-model="ui.connectedBy"
            :aria-label="t('monitor.connectionField')"
          >
            <option value="schemas">{{ t('monitor.schemas') }}</option>
            <option value="users">{{ t('monitor.users') }}</option>
          </select>
          <span v-else>{{ t('monitor.users') }}</span>
        </div>
        <button
          v-if="oracle && ui.view === 'sessions'"
          class="button secondary compact monitor-kill"
          :disabled="loading || !rows.length || !ui.checked.size"
          @click="showCommands"
        >
          kill_session
        </button>
      </div>
    </div>
    <p
      v-if="local"
      class="monitor-hint"
    >
      {{ t('monitor.local') }}
    </p>
    <p
      v-if="truncated"
      class="monitor-hint"
    >
      {{ t('monitor.limit') }}
    </p>
    <div
      class="monitor-panes"
      ref="pane"
    >
      <div
        class="monitor-master"
        :style="{ height: ui.details ? ui.ratio + '%' : '100%' }"
      >
        <p
          v-if="error"
          class="monitor-message error-text"
          role="alert"
        >
          {{ error }}
        </p>
        <SessionGrid
          v-else-if="visible.length"
          ref="grid"
          :key="ui.view"
          :rows="visible"
          :engine="engine"
          :group-by="ui.grouped ? ui.groupBy : ''"
          :layout="columns"
          :checked="ui.view === 'sessions' ? ui.checked : undefined"
          :identify="key"
          @check="checkRows"
          @inspect="sqlId = $event"
          :selected="selected"
          overview
          @select="choose"
        />
        <p
          v-else-if="!loading"
          class="monitor-message"
        >
          {{ t('monitor.empty') }}
        </p>
      </div>
      <template v-if="ui.details">
        <WorkspaceSplitter
          v-model="ui.ratio"
          class="editor-splitter"
          orientation="horizontal"
          :label="t('monitor.resize')"
          unit="%"
          :step="3"
          :min="20"
          :max="75"
          :reset-value="55"
          :pixels-per-unit="height / 100"
        />
        <div class="monitor-sub">
          <div class="monitor-tabs">
            <strong
              v-if="selected"
              class="monitor-identity"
            >
              {{
                local
                  ? selected.username
                  : (oracle ? 'SID ' : 'PID ') + selected.sid
              }}
            </strong>
            <button
              v-for="view in details"
              :key="view"
              :aria-pressed="ui.detail === view"
              @click="ui.detail = view"
            >
              {{ view === 'sessions' ? t('monitor.session') : label(view) }}
            </button>
          </div>
          <p
            v-if="detailTruncated"
            class="monitor-hint"
          >
            {{ t('monitor.limit') }}
          </p>
          <p
            v-if="detailError"
            class="monitor-message error-text"
            role="alert"
          >
            {{ detailError }}
          </p>
          <p
            v-else-if="!selected"
            class="monitor-message"
          >
            {{ t('monitor.select') }}
          </p>
          <p
            v-else-if="loading || pending"
            class="monitor-message"
          >
            {{ t('monitor.loading') }}
          </p>
          <template v-else-if="['statement', 'previous'].includes(ui.detail)">
            <div
              v-if="sql"
              class="monitor-sql"
            >
              <div>
                <button
                  v-if="oracle && detailRows[0].sql_id"
                  class="sql-id-link"
                  @click="sqlId = detailRows[0].sql_id"
                >
                  {{ detailRows[0].sql_id }}
                </button>
                <span v-else>{{
                  detailRows[0].running === false
                    ? t('monitor.previous')
                    : label(ui.detail)
                }}</span>
                <label>
                  <input
                    v-model="formatSessionSql"
                    type="checkbox"
                  />{{ t('monitor.format') }}
                </label>
                <button
                  class="button subtle compact"
                  :disabled="formatting"
                  :title="t('common.copy')"
                  :aria-label="t('common.copy')"
                  @click="copySql"
                >
                  <Icon
                    name="Copy"
                    :size="13"
                  /><span>{{ t('common.copy') }}</span>
                </button>
              </div>
              <pre><SqlCode :sql="shownSql" :database-type="engine"/></pre>
            </div>
            <p
              v-else
              class="monitor-message"
            >
              {{ t('monitor.emptySQL') }}
            </p>
          </template>
          <SessionPlan
            v-else-if="ui.detail === 'plan'"
            @inspect="sqlId = $event"
            :rows="detailRows"
          />
          <p
            v-else-if="!detailRows.length"
            class="monitor-message"
          >
            {{ t('monitor.empty') }}
          </p>
          <dl
            v-else-if="['sessions', 'process', 'io'].includes(ui.detail)"
            class="monitor-fields"
          >
            <div
              v-for="(value, name) in detailRows[0]"
              :key="name"
            >
              <dt>{{ name.toUpperCase() }}</dt>
              <dd>
                <button
                  v-if="oracle && name === 'sql_id' && value"
                  class="sql-id-link"
                  @click="sqlId = value"
                >
                  {{ value }}
                </button>
                <template v-else>{{ value ?? '—' }}</template>
              </dd>
            </div>
          </dl>
          <SessionGrid
            v-else
            :key="ui.detail"
            @inspect="sqlId = $event"
            :rows="detailRows"
            :engine="engine"
          />
        </div>
      </template>
    </div>
    <SessionColumns
      v-if="configuring"
      :engine="engine"
      :available="available"
      :layout="layout"
      :save="save"
      @close="configuring = false"
    />
    <KillSessionDialog
      v-if="commands"
      :commands="commands"
      @close="commands = ''"
    />
    <SqlStats
      v-if="sqlId"
      :sql-id="sqlId"
      :state="state"
      :blocked="blocked || loading"
      @close="sqlId = ''"
      @expired="emit('expired', $event)"
    />
  </section>
</template>
