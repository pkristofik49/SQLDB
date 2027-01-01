<script setup>
import { ref, shallowRef, computed, watch, onBeforeUnmount } from 'vue';
import { api } from '../api';
import { t, locale, messageText } from '../preferences';
import {
  matchesActivity,
  activitySource,
  activityRows,
} from '../activity-utils';
import SqlCode from './SqlCode.vue';

const props = defineProps({
  sessionId: String,
  databaseType: String,
  group: Object,
  search: String,
  source: String,
  now: Number,
});
const records = shallowRef(new Map()),
  loading = ref(false),
  error = ref('');
const nextBefore = ref(null),
  matchingCount = ref(0);
let version = 0;
const rows = computed(() =>
  [...records.value.values()].sort((a, b) => b.sequence - a.sequence),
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
}

async function load(reset = false) {
  const request = ++version;
  if (reset) {
    records.value = new Map();
    nextBefore.value = null;
    matchingCount.value = 0;
  }
  loading.value = true;
  error.value = '';
  const params = new URLSearchParams({
    limit: '100',
    search: props.search,
    source: props.source,
  });
  if (nextBefore.value) params.set('before', String(nextBefore.value));
  const base = `/sessions/${encodeURIComponent(props.sessionId)}/activity`;
  const group = encodeURIComponent(props.group.id);
  try {
    const data = await api(`${base}/groups/${group}/runs?${params}`);
    if (request !== version) return;
    merge(data.entries);
    nextBefore.value = data.nextBefore;
    const newer = rows.value.filter(
      (entry) => entry.sequence > data.lastSequence,
    ).length;
    matchingCount.value = data.matchingCount + newer;
  } catch (cause) {
    if (request === version) error.value = messageText(cause.message);
  } finally {
    if (request === version) loading.value = false;
  }
}
watch(
  [
    () => props.sessionId,
    () => props.group.id,
    () => props.search,
    () => props.source,
  ],
  () => load(true),
  { immediate: true },
);
function update(groupId, entry) {
  if (groupId !== props.group.id) return;
  if (
    records.value.has(entry.id) ||
    matchesActivity(entry, props.search, props.source)
  ) {
    const exists = records.value.has(entry.id);
    merge([entry]);
    if (!exists) matchingCount.value++;
  }
}
defineExpose({ update });
onBeforeUnmount(() => version++);
function time(entry) {
  return new Date(entry.startedAt).toLocaleTimeString(locale.value, {
    hour12: false,
  });
}
function duration(entry) {
  const elapsed =
    entry.state === 'running'
      ? Math.max(0, props.now - entry.startedAt)
      : (entry.duration ?? 0);
  return `${Math.round(elapsed).toLocaleString(locale.value)} ms`;
}
</script>
<template>
  <div
    class="activity-runs"
    :aria-busy="loading"
  >
    <h3>{{ t('activity.details') }} #{{ group.sequence }}</h3>
    <p class="muted">{{ t(activitySource(group)) }}</p>
    <pre class="activity-detail-code"><SqlCode
      :sql="group.sql"
      :database-type="databaseType"
    /></pre>
    <h3>{{ t('activity.runsTitle', { count: group.runCount }) }}</h3>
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
    <article
      v-for="entry in rows"
      :key="entry.id"
      class="activity-run"
    >
      <header>
        <strong>#{{ entry.sequence }} · {{ time(entry) }}</strong>
        <span :class="entry.state">
          {{ t(`activity.state.${entry.state}`) }} · {{ duration(entry) }}
        </span>
      </header>
      <p class="muted">
        {{ t(activitySource(entry)) }}
        <span
          v-if="entry.rowCount != null"
          class="activity-run-rows"
        >
          · {{ t('activity.rows') }} {{ activityRows(entry, locale) }}
        </span>
      </p>
      <h4>{{ t('activity.binds') }}</h4>
      <pre class="activity-detail-bindings">{{
        Object.keys(entry.binds ?? {}).length
          ? JSON.stringify(entry.binds, null, 2)
          : t('activity.noBinds')
      }}</pre>
      <p
        v-if="entry.error"
        class="error-message"
      >
        {{ messageText(entry.error) }}
      </p>
    </article>
    <p
      v-if="!rows.length"
      class="activity-empty"
    >
      {{ t(loading ? 'activity.loading' : 'activity.noResults') }}
    </p>
    <footer class="activity-runs-footer">
      <span>{{
        t('activity.runsLoaded', {
          count: rows.length,
          total: matchingCount,
        })
      }}</span>
      <button
        v-if="nextBefore"
        class="button"
        :disabled="loading"
        @click="load()"
      >
        {{ t(loading ? 'activity.loading' : 'activity.loadMoreRuns') }}
      </button>
    </footer>
  </div>
</template>
