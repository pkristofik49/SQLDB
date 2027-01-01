<script setup>
import {
  inject,
  ref,
  shallowRef,
  computed,
  watch,
  onMounted,
  onBeforeUnmount,
} from 'vue';
import { t, locale, messageText } from '../preferences';
import { api } from '../api';
import { startCall } from '../network-history';
import {
  matchesActivity,
  activitySource,
  activityRows,
} from '../activity-utils';
import Icon from './AppIcon.vue';
import ActivityRuns from './ActivityRuns.vue';
import SqlCode from './SqlCode.vue';

const streamFor = inject('activityStream', (url) => new EventSource(url));
const props = defineProps({
  sessionId: String,
  databaseType: String,
  connectionName: String,
  showConnection: Boolean,
  paused: Boolean,
});
const emit = defineEmits(['closed']);
const snapshot = shallowRef({ current: null, last: null });
const unavailable = ref(false),
  now = ref(Date.now()),
  dialog = ref(null);
const context = ref({ id: '', name: '', count: 0, groupCount: 0 });
const opened = ref(false),
  records = shallowRef(new Map());
const search = ref(''),
  filter = ref('all'),
  selectedId = ref('');
const nextBefore = ref(null),
  loading = ref(false),
  error = ref('');
const runsViewer = ref(null);
let stream = null,
  clock,
  debounce,
  requestVersion = 0;

const rows = computed(() =>
  [...records.value.values()].sort((a, b) => b.sequence - a.sequence),
);
const detail = computed(() => records.value.get(selectedId.value));
const summary = computed(() =>
  t('activity.summary', {
    sql: context.value.groupCount,
    count: context.value.count,
  }),
);
function merge(entries) {
  const updated = new Map(records.value);
  for (const entry of entries) {
    if (
      !updated.has(entry.id) ||
      updated.get(entry.id).revision <= entry.revision
    ) {
      updated.set(entry.id, entry);
    }
  }
  records.value = updated;
  if (!selectedId.value) {
    const match = rows.value.find((row) => row.sql === query.value?.sql);
    selectedId.value = match?.id ?? rows.value[0]?.id ?? '';
  }
}
function includeChange(state) {
  if (records.value.has(state.group.id)) return true;
  return matchesActivity(state.entry, search.value, filter.value);
}
watch(
  () => [props.sessionId, props.paused],
  ([id, paused], previous, onCleanup) => {
    stream?.close();
    stream = null;
    if (!id || id !== context.value.id)
      snapshot.value = { current: null, last: null };
    else if (paused)
      snapshot.value = { current: null, last: snapshot.value.last };
    unavailable.value = false;
    if (!id) {
      if (context.value.id) context.value.closed = true;
      return;
    }
    if (id !== context.value.id) {
      dialog.value?.close();
      opened.value = false;
      requestVersion++;
      records.value = new Map();
      selectedId.value = '';
      context.value = {
        id,
        name: props.connectionName,
        count: 0,
        groupCount: 0,
        closed: false,
      };
    }
    if (paused) return;
    const path = `/sessions/${encodeURIComponent(id)}/activity`;
    const source = streamFor('/api' + path);
    stream = source;
    source.onopen = () => {
      if (stream !== source) return;
      unavailable.value = false;
      if (opened.value) load(true);
    };
    source.onerror = () => {
      if (stream === source) {
        startCall(path, 'SSE')(0);
        unavailable.value = true;
      }
    };
    source.addEventListener('activity', (event) => {
      if (stream !== source) return;
      try {
        const state = JSON.parse(event.data);
        startCall(path, 'SSE')(200, state);
        snapshot.value = state;
        unavailable.value = false;
        now.value = Date.now();
        context.value = {
          ...context.value,
          count: state.count,
          groupCount: state.groupCount,
          closed: state.closed,
        };
        if (opened.value && state.group) {
          if (includeChange(state)) merge([state.group]);
          runsViewer.value?.update(state.group.id, state.entry);
        }
        if (state.closed) {
          source.close();
          emit('closed', id);
        }
      } catch {
        unavailable.value = true;
      }
    });
    onCleanup(() => {
      source.close();
      if (stream === source) stream = null;
    });
  },
  { immediate: true },
);

const query = computed(() => snapshot.value.current || snapshot.value.last);
const running = computed(() => !!snapshot.value.current && !unavailable.value);
const label = computed(() =>
  unavailable.value
    ? 'activity.unavailable'
    : running.value
      ? 'activity.running'
      : query.value?.state === 'error'
        ? 'activity.failed'
        : query.value
          ? 'activity.last'
          : 'activity.idle',
);
function duration(entry) {
  const elapsed =
    entry.state === 'running'
      ? Math.max(0, now.value - entry.startedAt)
      : (entry.duration ?? 0);
  return `${Math.round(elapsed).toLocaleString(locale.value)} ms`;
}
function time(entry) {
  return new Date(entry.startedAt).toLocaleTimeString(locale.value, {
    hour12: false,
  });
}
async function load(reset = false) {
  const version = ++requestVersion,
    id = context.value.id;
  if (reset) {
    records.value = new Map();
    selectedId.value = '';
    nextBefore.value = null;
  }
  loading.value = true;
  error.value = '';
  const params = new URLSearchParams({
    limit: '100',
    search: search.value,
    source: filter.value,
  });
  if (nextBefore.value) params.set('before', String(nextBefore.value));
  try {
    const data = await api(
      `/sessions/${encodeURIComponent(id)}/activity/groups?${params}`,
    );
    if (version !== requestVersion) return;
    merge(data.focusGroup ? [data.focusGroup, ...data.entries] : data.entries);
    nextBefore.value = data.nextBefore;
    context.value = {
      ...context.value,
      groupCount: Math.max(context.value.groupCount, data.count),
      count: Math.max(context.value.count, data.runCount),
      closed: context.value.closed || data.closed,
    };
  } catch (cause) {
    if (version === requestVersion) error.value = messageText(cause.message);
  } finally {
    if (version === requestVersion) loading.value = false;
  }
}
function showHistory() {
  if (!context.value.id) return;
  opened.value = true;
  dialog.value.showModal();
  load(true);
}
function closeHistory() {
  opened.value = false;
  requestVersion++;
  clearTimeout(debounce);
}
watch(
  [search, filter],
  () => {
    clearTimeout(debounce);
    requestVersion++;
    records.value = new Map();
    selectedId.value = '';
    nextBefore.value = null;
    if (opened.value) {
      loading.value = true;
      debounce = setTimeout(() => load(), 200);
    }
  },
  { flush: 'sync' },
);
onMounted(() => {
  clock = setInterval(() => (now.value = Date.now()), 250);
});
onBeforeUnmount(() => {
  stream?.close();
  clearInterval(clock);
  clearTimeout(debounce);
  requestVersion++;
});
</script>
<template>
  <button
    class="query-activity"
    :class="{ running, failed: query?.state === 'error' }"
    :aria-label="t('activity.openHistory')"
    :disabled="!context.id"
    @click="showHistory"
  >
    <Icon
      :name="
        unavailable
          ? 'WifiOff'
          : running
            ? 'LoaderCircle'
            : query?.state === 'error'
              ? 'CircleAlert'
              : 'Terminal'
      "
      :class="{ spinning: running }"
      :size="14"
    />
    <span
      class="query-activity-label"
      role="status"
      >{{ t(label) }}</span
    >
    <span
      v-if="query"
      class="query-activity-source"
    >
      {{ t(activitySource(query)) }}
    </span>
    <span
      v-if="showConnection && connectionName"
      class="query-activity-connection"
      :title="connectionName"
    >
      {{ connectionName }}
    </span>
    <span
      class="query-activity-sql"
      :title="query?.sql"
    >
      <SqlCode
        :sql="query?.sql || t('activity.empty')"
        :database-type="databaseType"
      />
    </span>
    <span
      v-if="query?.rowCount != null"
      class="query-activity-rows"
    >
      {{ t('activity.rows') }} {{ activityRows(query, locale) }}
    </span>
    <span class="query-activity-count">{{ summary }}</span>
    <span
      v-if="query && !unavailable"
      class="query-activity-duration"
    >
      {{ duration(query) }}
    </span>
    <Icon
      name="ExternalLink"
      :size="13"
    />
  </button>
  <dialog
    ref="dialog"
    class="modal query-activity-modal"
    aria-labelledby="activity-title"
    @close="closeHistory"
  >
    <header class="activity-history-heading">
      <div>
        <h2 id="activity-title">{{ t('activity.historyTitle') }}</h2>
        <p class="muted">
          {{ context.name }} · {{ summary }}
          <span v-if="context.closed">· {{ t('activity.sessionEnded') }}</span>
        </p>
      </div>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        @click="dialog.close()"
      >
        <Icon name="X" />
      </button>
    </header>
    <div class="activity-history-toolbar">
      <label
        ><span>{{ t('activity.search') }}</span>
        <input
          v-model="search"
          type="search"
          maxlength="2000"
          :placeholder="t('activity.searchHint')"
        />
      </label>
      <label
        ><span>{{ t('activity.source') }}</span>
        <select v-model="filter">
          <option value="all">{{ t('activity.all') }}</option>
          <option value="user">{{ t('activity.user') }}</option>
          <option value="internal">{{ t('activity.internal') }}</option>
        </select>
      </label>
    </div>
    <p
      v-if="error"
      class="error-message"
      role="alert"
    >
      {{ error }}
      <button
        class="button"
        @click="load(true)"
      >
        {{ t('activity.retry') }}
      </button>
    </p>
    <div class="activity-history-body">
      <section
        class="activity-history-list"
        :aria-label="t('activity.historyTitle')"
        :aria-busy="loading"
      >
        <div class="activity-history-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{{ t('activity.started') }}</th>
                <th class="activity-connection">
                  {{ t('activity.connection') }}
                </th>
                <th>SQL</th>
                <th class="activity-run-count">{{ t('activity.runCount') }}</th>
                <th
                  class="activity-row-count"
                  :title="t('activity.latestRows')"
                >
                  {{ t('activity.rows') }}
                </th>
                <th>{{ t('activity.state') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="entry in rows"
                :key="entry.id"
                :class="{ selected: entry.id === selectedId }"
                @click="selectedId = entry.id"
              >
                <td>{{ entry.sequence }}</td>
                <td>{{ time(entry) }}</td>
                <td
                  class="activity-connection"
                  :title="context.name"
                >
                  {{ context.name }}
                </td>
                <td>
                  <button
                    class="activity-entry-sql"
                    :aria-pressed="entry.id === selectedId"
                    @click="selectedId = entry.id"
                  >
                    <SqlCode
                      :sql="entry.sql"
                      :database-type="databaseType"
                    />
                    <small>{{ t(activitySource(entry)) }}</small>
                  </button>
                </td>
                <td class="activity-run-count">{{ entry.runCount }}</td>
                <td
                  class="activity-row-count"
                  :title="t('activity.latestRows')"
                >
                  {{ activityRows(entry, locale) }}
                </td>
                <td :class="entry.state">
                  {{ t(`activity.state.${entry.state}`) }}
                  <small>{{ duration(entry) }}</small>
                </td>
              </tr>
            </tbody>
          </table>
          <p
            v-if="!rows.length"
            class="activity-empty"
          >
            {{ t(loading ? 'activity.loading' : 'activity.noResults') }}
          </p>
        </div>
        <footer>
          <span>{{
            t('activity.groupsLoaded', {
              count: rows.length,
              total: context.groupCount,
            })
          }}</span>
          <button
            v-if="nextBefore"
            class="button"
            :disabled="loading"
            @click="load()"
          >
            {{ t(loading ? 'activity.loading' : 'activity.loadMore') }}
          </button>
        </footer>
      </section>
      <section
        class="activity-history-detail"
        :aria-label="t('activity.details')"
      >
        <ActivityRuns
          v-if="detail"
          ref="runsViewer"
          :session-id="context.id"
          :database-type="databaseType"
          :group="detail"
          :search="search"
          :source="filter"
          :now="now"
        />
        <p
          v-else
          class="activity-empty"
        >
          {{ t('activity.select') }}
        </p>
      </section>
    </div>
  </dialog>
</template>
