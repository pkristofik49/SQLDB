<script setup>
import { confirmAction } from '../dialog';
import { ref, computed, watch } from 'vue';
import { t } from '../preferences';
import { calls, readBodies, clearCalls, memoryOnly } from '../network-history';
import Icon from './AppIcon.vue';

defineEmits(['close']);
const filter = ref('');
const kind = ref('');
const selected = ref('');
const grouped = ref(false);
const groupBy = ref('method');
const closed = ref(new Set());
const limits = ref(new Map());
const limit = (key) => limits.value.get(key) ?? 100;
const side = ref('response');
const bodies = ref(null);
const page = ref(0);
const size = 100000;
const failed = (call) => call.status === 0 || call.status >= 400;
const rows = computed(() => {
  const search = filter.value.toLowerCase().trim();
  return [...calls.values()]
    .filter((call) => {
      if (kind.value === 'errors' && !failed(call)) return false;
      if (kind.value === 'http' && call.method === 'SSE') return false;
      if (kind.value === 'sse' && call.method !== 'SSE') return false;
      return (
        !search ||
        [call.path, call.method, call.status]
          .join(' ')
          .toLowerCase()
          .includes(search)
      );
    })
    .sort((a, b) => b.time - a.time);
});
const groups = computed(() => {
  if (!grouped.value) return new Map([['', rows.value]]);
  const result = new Map();
  for (const row of rows.value) {
    const key = row[groupBy.value];
    if (!result.has(key)) result.set(key, []);
    result.get(key).push(row);
  }
  return result;
});
const allClosed = computed(() =>
  [...groups.value.keys()].every((key) => closed.value.has(key)),
);
const groupLabel = computed(() =>
  t(allClosed.value ? 'monitor.expand' : 'monitor.collapse'),
);
function toggleAll() {
  closed.value = allClosed.value ? new Set() : new Set(groups.value.keys());
}
function toggle(key) {
  if (closed.value.has(key)) closed.value.delete(key);
  else closed.value.add(key);
}
watch([filter, kind, grouped, groupBy], () => {
  limits.value.clear();
  closed.value.clear();
});
const active = computed(
  () => rows.value.find((row) => row.id === selected.value) ?? rows.value[0],
);
watch([filter, kind], () => {
  selected.value = '';
});
watch(
  active,
  async (call, _, cleanup) => {
    let stale = false;
    cleanup(() => {
      stale = true;
    });
    bodies.value = null;
    page.value = 0;
    if (!call) return;
    if (!selected.value) selected.value = call.id;
    const data = await readBodies(call.id);
    if (!stale) bodies.value = data;
  },
  { immediate: true },
);
watch(side, () => {
  page.value = 0;
});
const json = computed(() => {
  const raw = bodies.value?.[side.value];
  if (!raw) return '';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
});
async function clear() {
  if (await confirmAction(t('network.confirm'), 'network.clear')) clearCalls();
}
function time(value) {
  return (
    new Date(value).toTimeString().slice(0, 8) +
    '.' +
    String(value % 1000).padStart(3, '0')
  );
}
</script>
<template>
  <section class="network-page">
    <header>
      <Icon
        name="Network"
        :size="23"
      />
      <h1>{{ t('network.title') }}</h1>
      <span
        >{{ t('network.today') }} · {{ rows.length }} / {{ calls.size }}</span
      >
      <button
        class="icon-button"
        :title="t('network.clear')"
        :aria-label="t('network.clear')"
        :disabled="!calls.size"
        @click="clear"
      >
        <Icon
          name="Trash2"
          :size="16"
        />
      </button>
      <button
        class="icon-button"
        :title="t('common.close')"
        :aria-label="t('common.close')"
        @click="$emit('close')"
      >
        <Icon name="X" />
      </button>
    </header>
    <div class="tools">
      <input
        v-model="filter"
        type="search"
        :placeholder="t('network.search')"
        :aria-label="t('network.search')"
      />
      <select
        v-model="kind"
        :aria-label="t('network.filter')"
      >
        <option value="">{{ t('network.all') }}</option>
        <option value="http">HTTP</option>
        <option value="sse">SSE</option>
        <option value="errors">{{ t('network.errors') }}</option>
      </select>
      <div class="group-tools">
        <label
          ><input
            type="checkbox"
            v-model="grouped"
          />
          {{ t('monitor.groupBy') }}</label
        >
        <select
          v-model="groupBy"
          :aria-label="t('monitor.groupField')"
        >
          <option value="method">{{ t('network.method') }}</option>
          <option value="path">URL</option>
        </select>
        <button
          v-if="grouped && rows.length"
          class="icon-button"
          :title="groupLabel"
          :aria-label="groupLabel"
          @click="toggleAll"
        >
          <Icon
            :name="allClosed ? 'ChevronDown' : 'ChevronUp'"
            :size="14"
          />
        </button>
      </div>
    </div>
    <p
      v-if="memoryOnly"
      role="status"
    >
      {{ t('network.memory') }}
    </p>
    <div class="requests">
      <div class="row heading">
        <span>{{ t('network.time') }}</span>
        <span>{{ t('network.method') }}</span>
        <span>URL</span>
        <span>{{ t('network.status') }}</span>
        <span>{{ t('network.duration') }}</span>
      </div>
      <template
        v-for="[key, items] in groups"
        :key="key"
      >
        <button
          v-if="grouped"
          class="network-group"
          :aria-expanded="!closed.has(key)"
          @click="toggle(key)"
        >
          <Icon
            :name="closed.has(key) ? 'ChevronRight' : 'ChevronDown'"
            :size="14"
          />
          <span :title="key">{{ key }}</span><b>{{ items.length }}</b>
        </button>
        <template v-if="!closed.has(key)">
          <button
            v-for="row in items.slice(0, limit(key))"
            :key="row.id"
            class="row"
            :aria-pressed="active?.id === row.id"
            @click="selected = row.id"
          >
            <time>{{ time(row.time) }}</time>
            <b>{{ row.method }}</b>
            <span :title="row.path">{{ row.path }}</span>
            <b :class="{ failed: failed(row) }">{{
              row.status === 0 ? t('network.error') : (row.status ?? '…')
            }}</b>
            <span>{{
              row.duration == null || row.method === 'SSE'
                ? '—'
                : row.duration + ' ms'
            }}</span>
          </button>
          <button
            v-if="limit(key) < items.length"
            class="button secondary"
            @click="limits.set(key, limit(key) + 100)"
          >
            {{ t('network.more') }}
          </button>
        </template>
      </template>
      <p v-if="!rows.length">{{ t('network.empty') }}</p>
    </div>
    <div
      v-if="active"
      class="detail"
    >
      <div class="target">{{ active.method }} {{ active.path }}</div>
      <div class="tabs">
        <button
          v-for="key in ['request', 'response', 'headers']"
          :key="key"
          :aria-pressed="side === key"
          @click="side = key"
        >
          {{ t(`network.${key}`) }}
        </button>
        <template v-if="json.length > size">
          <button
            :disabled="!page"
            :aria-label="t('network.previous')"
            @click="page--"
          >
            <Icon name="ChevronLeft" />
          </button>
          {{ page + 1 }} / {{ Math.ceil(json.length / size) }}
          <button
            :disabled="(page + 1) * size >= json.length"
            :aria-label="t('network.next')"
            @click="page++"
          >
            <Icon name="ChevronRight" />
          </button>
        </template>
      </div>
      <div
        v-if="side === 'headers'"
        class="headers"
      >
        <section
          v-for="key in ['requestHeaders', 'responseHeaders']"
          :key="key"
        >
          <h2>{{ t(`network.${key}`) }}</h2>
          <dl v-if="bodies?.[key]?.length">
            <template
              v-for="[name, value] in bodies[key]"
              :key="name"
            >
              <dt>{{ name }}</dt>
              <dd>{{ value }}</dd>
            </template>
          </dl>
          <p v-else>{{ t('network.noHeaders') }}</p>
        </section>
      </div>
      <pre
        v-else
        :key="active.id + side + page"
        >{{
          json.slice(page * size, (page + 1) * size) ||
          (active.status == null && side === 'response'
            ? t('activity.state.running')
            : t('network.noBody'))
        }}</pre>
    </div>
  </section>
</template>
<style scoped>
.network-page {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
  padding: 16px 20px;
  gap: 10px;
  font-size: 0.8125rem;
  container-type: inline-size;
}
header,
.tools,
.tabs {
  display: flex;
  align-items: center;
  gap: 8px;
}
h1 {
  font-size: 1.15rem;
  font-weight: 600;
}
header span {
  margin-right: auto;
  color: var(--muted);
}
header > svg,
b {
  color: var(--green);
}
.tools {
  flex-wrap: wrap;
}
.tools > input {
  flex: 1 1 175px;
  min-width: 0;
}
.tools > input,
.tools select {
  height: 32px;
  padding: 4px 10px;
}
.group-tools,
.group-tools label,
.network-group {
  display: flex;
  align-items: center;
  gap: 7px;
}
.group-tools input {
  accent-color: var(--green);
}
.network-group {
  width: 100%;
  min-width: 475px;
  padding: 7px 10px;
  background: color-mix(in srgb, var(--green) 8%, transparent);
  border-bottom: 1px solid var(--line);
  justify-content: flex-start;
  font-weight: 600;
}
.network-group span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.network-group b {
  margin-left: auto;
  font-family: var(--mono);
}
.requests,
.detail {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 6px;
}
.row {
  display: grid;
  grid-template-columns: 98px 60px minmax(100px, 1fr) 65px 84px;
  min-width: 475px;
  gap: 8px;
  font: 0.75rem var(--mono);
  width: 100%;
  padding: 7px 10px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}
.heading {
  position: sticky;
  top: 0;
  background: var(--panel);
  color: var(--muted);
  font: inherit;
}
.row > :last-child,
.row > :nth-child(4) {
  text-align: right;
}
.row span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.row:hover:not(.heading),
.row[aria-pressed='true'] {
  background: color-mix(in srgb, var(--green) 15%, transparent);
}
.row[aria-pressed='true'] {
  box-shadow: inset 3px 0 var(--green);
}
.failed {
  color: var(--theme-ink-ec9b98, #ec9b98);
}
.detail {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.target {
  padding: 10px 12px;
  font: 0.75rem var(--mono);
  overflow-wrap: anywhere;
  max-height: 30%;
  overflow: auto;
}
.tabs {
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
  flex-wrap: wrap;
}
.tabs button {
  padding: 6px 0;
  color: var(--muted);
}
.tabs button:nth-child(3) {
  margin-right: auto;
}
.tabs button[aria-pressed='true'] {
  color: var(--green);
  box-shadow: inset 0 -2px var(--green);
}
.headers {
  overflow: auto;
  padding: 0 12px 12px;
  user-select: text;
}
.headers h2 {
  margin: 12px 0 6px;
  font-size: 0.81rem;
}
.headers dl {
  margin: 0;
  display: grid;
  grid-template-columns: minmax(0, 30%) minmax(0, 1fr);
  gap: 4px 12px;
  font: 0.75rem/1.5 var(--mono);
  overflow-wrap: anywhere;
}
.headers dt {
  color: var(--muted);
}
.headers dd {
  margin: 0;
}
pre {
  flex: 1;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 0;
  padding: 12px;
  font: 0.75rem/1.5 var(--mono);
  user-select: text;
}
p {
  padding: 10px;
  color: var(--muted);
}
@container (max-width:460px) {
  header {
    flex-wrap: wrap;
  }
  .tools > input {
    width: 55%;
  }
}
</style>
