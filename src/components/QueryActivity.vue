<script setup>
import {
  ref,
  shallowRef,
  computed,
  watch,
  onMounted,
  onBeforeUnmount,
} from 'vue';
import { t, locale, messageText } from '../preferences';
import { api } from '../api';
import Icon from './AppIcon.vue';
const props = defineProps({ sessionId: String, connectionName: String }),
  emit = defineEmits(['closed']);
const snapshot = shallowRef({ current: null, last: null }),
  unavailable = ref(false),
  now = ref(Date.now()),
  dialog = ref(null);
const context = ref({ id: '', name: '', count: 0, closed: false }),
  opened = ref(false),
  records = shallowRef(new Map());
const search = ref(''),
  filter = ref('all'),
  selectedId = ref(''),
  nextBefore = ref(null),
  loading = ref(false),
  error = ref('');
let stream = null,
  clock,
  debounce,
  requestVersion = 0;
const matches = (entry) =>
  (filter.value === 'all' || entry.source === filter.value) &&
  `${entry.sql}\n${JSON.stringify(entry.binds ?? [])}`
    .toLowerCase()
    .includes(search.value.trim().toLowerCase());
function merge(entries) {
  const updated = new Map(records.value);
  for (const entry of entries)
    if (
      matches(entry) &&
      (!updated.has(entry.id) ||
        updated.get(entry.id).revision <= entry.revision)
    )
      updated.set(entry.id, entry);
  records.value = updated;
}
watch(
  () => props.sessionId,
  (id, previous, onCleanup) => {
    stream?.close();
    stream = null;
    snapshot.value = { current: null, last: null };
    unavailable.value = false;
    if (!id) return;
    if (id !== context.value.id) {
      dialog.value?.close();
      opened.value = false;
      requestVersion++;
      records.value = new Map();
      context.value = {
        id,
        name: props.connectionName,
        count: 0,
        closed: false,
      };
    }
    const source = new EventSource(
      `/api/sessions/${encodeURIComponent(id)}/activity`,
    );
    stream = source;
    source.onopen = () => {
      if (stream === source) unavailable.value = false;
    };
    source.onerror = () => {
      if (stream === source) unavailable.value = true;
    };
    source.addEventListener('activity', (event) => {
      if (stream !== source) return;
      try {
        const state = JSON.parse(event.data);
        snapshot.value = state;
        unavailable.value = false;
        now.value = Date.now();
        context.value = {
          ...context.value,
          count: state.count,
          closed: state.closed,
        };
        if (opened.value && state.entry) merge([state.entry]);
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
const query = computed(() => snapshot.value.current || snapshot.value.last),
  running = computed(() => !!snapshot.value.current && !unavailable.value);
const label = computed(() =>
  unavailable.value
    ? 'activity.unavailable'
    : running.value
      ? query.value.phase === 'prepare'
        ? 'activity.preparing'
        : 'activity.running'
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
const rows = computed(() =>
    [...records.value.values()]
      .filter(matches)
      .sort((a, b) => b.sequence - a.sequence),
  ),
  detail = computed(() => records.value.get(selectedId.value));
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
  if (!reset && nextBefore.value)
    params.set('before', String(nextBefore.value));
  try {
    const data = await api(
      `/sessions/${encodeURIComponent(id)}/activity/history?${params}`,
    );
    if (version !== requestVersion) return;
    merge(data.entries);
    nextBefore.value = data.nextBefore;
    context.value = {
      ...context.value,
      count: Math.max(context.value.count, data.count),
      closed: context.value.closed || data.closed,
    };
    if (!selectedId.value) selectedId.value = rows.value[0]?.id ?? '';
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
      >{{ t(label) }}</span><span
      v-if="query"
      class="query-activity-source"
      >{{
        t(query.source === 'user' ? 'activity.user' : 'activity.internal')
      }}</span
    >
    <span
      class="query-activity-sql"
      :title="query?.sql"
      ><code>{{ query?.sql || t('activity.empty') }}</code></span
    ><span class="query-activity-count">{{ context.count }} SQL</span
    ><span
      v-if="query && !unavailable"
      class="query-activity-duration"
      >{{ duration(query) }}</span
    ><Icon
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
          {{ context.name }} · {{ context.count }} SQL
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
        ><span>{{ t('activity.search') }}</span
        ><input
          v-model="search"
          type="search"
          maxlength="2000"
          :placeholder="t('activity.searchHint')" /></label
      ><label
        ><span>{{ t('activity.source') }}</span
        ><select v-model="filter">
          <option value="all">{{ t('activity.all') }}</option>
          <option value="user">{{ t('activity.user') }}</option>
          <option value="internal">{{ t('activity.internal') }}</option>
        </select></label
      >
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
                <th>SQL</th>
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
                <td>
                  <button
                    class="activity-entry-sql"
                    :aria-pressed="entry.id === selectedId"
                    @click="selectedId = entry.id"
                  >
                    <code>{{ entry.sql }}</code><small
                      >{{
                        t(
                          entry.source === 'user'
                            ? 'activity.user'
                            : 'activity.internal',
                        )
                      }}
                      · {{ t(`activity.phase.${entry.phase}`) }}</small
                    >
                  </button>
                </td>
                <td :class="entry.state">
                  {{ t(`activity.state.${entry.state}`)
                  }}<small>{{ duration(entry) }}</small>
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
            t('activity.loaded', { count: rows.length, total: context.count })
          }}</span><button
            v-if="nextBefore"
            class="button"
            :disabled="loading"
            @click="load()"
          >
            {{ t(loading ? 'activity.loading' : 'activity.loadMore') }}</button
          ><span v-else-if="loading">{{ t('activity.loading') }}</span>
        </footer>
      </section>
      <section
        class="activity-history-detail"
        :aria-label="t('activity.details')"
      >
        <template v-if="detail"
          ><h3>{{ t('activity.details') }} #{{ detail.sequence }}</h3>
          <p class="muted">
            {{ time(detail) }} · {{ t(`activity.state.${detail.state}`) }} ·
            {{ duration(detail) }}
          </p>
          <p class="muted">
            {{
              t(
                detail.source === 'user'
                  ? 'activity.user'
                  : 'activity.internal',
              )
            }}
            · {{ t(`activity.phase.${detail.phase}`) }}
          </p>
          <pre class="activity-detail-code">{{ detail.sql }}</pre>
          <template v-if="detail.binds?.length"
            ><h3>{{ t('activity.binds') }}</h3>
            <pre class="activity-detail-bindings">{{
              JSON.stringify(detail.binds, null, 2)
            }}</pre>
          </template>
          <p
            v-if="detail.error"
            class="error-message"
          >
            {{ messageText(detail.error) }}
          </p></template
        >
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
