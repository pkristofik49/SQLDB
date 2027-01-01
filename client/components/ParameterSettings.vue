<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { startupDefaults } from '../../shared/settings-defaults';
import { t } from '../preferences';
import { api } from '../api';
import { parameters } from '../parameters';
import Icon from './AppIcon.vue';

const props = defineProps({
  settings: Object,
  current: Object,
  appearance: Object,
  browser: Object,
});
const emit = defineEmits(['section', 'library']);
const search = ref('');
const changed = ref(false);
const restart = ref(false);
const info = ref({});
const notice = ref('');
watch([search, changed, restart], () => {
  notice.value = '';
});
const unavailable = ref(false);
const all = computed(() =>
  parameters(props, info.value, (k) => emit('library', k)),
);
const normalize = (text) =>
  String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const visible = computed(() => {
  const words = normalize(search.value).trim().split(/\s+/);
  return all.value.filter((row) => {
    if (changed.value && !row.changed) return false;
    if (restart.value && !row.restart) return false;
    const text = normalize(
      [
        row.key,
        row.name,
        row.section && t(row.section),
        display(row, row.value),
        display(row, row.initial),
        source(row),
      ].join(' '),
    );
    return words.every((word) => text.includes(word));
  });
});
function source(row) {
  return t(`parameters.${row.source}`);
}
function display(row, value) {
  if (row.label) return row.label(value);
  if (typeof value === 'boolean') return t(value ? 'common.yes' : 'common.no');
  if (Array.isArray(value)) return value.join(', ') || '—';
  if (value && typeof value === 'object') return JSON.stringify(value);
  if (row.key === 'locale')
    return t(value === 'cs' ? 'settings.czechName' : 'settings.englishName');
  if (row.choices?.includes('boldItalic')) return t(`font.${value}`);
  if (value === 'original') return t('grid.original');
  return value || value === 0 ? String(value) : (row.fallback ?? '—');
}
function range(row) {
  if (row.source === 'fixed') return t('parameters.readOnly');
  if (row.range) return row.range.min + '–' + row.range.max;
  if (row.choices) return row.choices.map((v) => display(row, v)).join(' / ');
  if (row.color) return '#RRGGBB / #RRGGBBAA';
  if (typeof row.initial === 'boolean')
    return t('common.yes') + ' / ' + t('common.no');
  if (row.key === 'databaseLabel') return 'DATABASE_NAME · ≤ 256';
  if (row.key === 'explorerTypes')
    return t('settings.types') + ' · ' + row.initial.order.length;
  if (row.key === 'connectionToolbar') return t('toolbar.title');
  if (row.key === 'activityBar') return t('bar.title');
  return row.restart || row.fallback ? t('parameters.path') : '—';
}
function valid(row) {
  const n = row.value;
  if (row.range && row.set) {
    const { min, max, step = 1 } = row.range;
    return (
      Number.isFinite(n) &&
      n >= min &&
      n <= max &&
      Number.isInteger(n * (step === 1 ? 1 : 10))
    );
  }
  return !row.color || /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(n);
}
async function copy(key) {
  try {
    await navigator.clipboard.writeText(key);
    notice.value = t('parameters.copied', { key });
  } catch {
    notice.value = t('parameters.copyError', { key });
  }
}
// A previously started local server may still return ordinary settings.
// The built-in worksheet directory is always <data directory>/worksheets.
function localInfo(data) {
  const folder = data.defaultWorksheetDirectory;
  if (!folder || !/[\\/]worksheets$/.test(folder)) return null;
  const directory = folder.slice(0, -'worksheets'.length - 1);
  const port = import.meta.env.DEV
    ? startupDefaults.PORT
    : Number(location.port);
  const initial = /[\\/]data$/.test(directory)
    ? directory
    : startupDefaults.SQLDB_DATA_DIR;
  return {
    inferred: true,
    startup: {
      PORT: { value: port, initial: startupDefaults.PORT },
      SQLDB_DATA_DIR: { value: directory, initial },
    },
  };
}
async function load() {
  unavailable.value = false;
  try {
    const data = await api('/settings?overview=1');
    info.value = data.startup ? data : (localInfo(data) ?? {});
    unavailable.value = !info.value.startup;
  } catch {
    unavailable.value = true;
  }
}
onMounted(load);
</script>
<template>
  <div class="parameters">
    <div class="filters">
      <h3>
        {{ t('parameters.title') }}
        <small>{{ visible.length }} / {{ all.length }}</small>
      </h3>
      <input
        type="search"
        v-model="search"
        :placeholder="t('parameters.search')"
        :aria-label="t('parameters.search')"
      />
      <label
        ><input
          type="checkbox"
          v-model="changed"
        />{{ t('parameters.changed') }}</label
      >
      <label
        ><input
          type="checkbox"
          v-model="restart"
        />{{ t('parameters.restart') }}</label
      >
    </div>
    <p
      v-if="unavailable"
      role="alert"
    >
      {{ t('parameters.unavailable') }}
      <button
        class="button subtle"
        @click="load"
      >
        {{ t('common.retry') }}
      </button>
    </p>
    <p role="status">
      {{ notice || t(restart ? 'parameters.startupHelp' : 'parameters.help') }}
    </p>
    <div class="parameter-scroll">
      <table :aria-label="t('parameters.title')">
        <thead>
          <tr>
            <th>{{ t('parameters.name') }}</th>
            <th>{{ t('parameters.value') }}</th>
            <th>{{ t('parameters.default') }}</th>
            <th>{{ t('parameters.source') }}</th>
            <th
              :aria-label="t('display.reset')"
              :title="t('display.reset')"
            >
              <Icon
                name="Undo2"
                :size="15"
              />
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in visible"
            :key="row.key"
            :data-key="row.key"
            :class="{ changed: row.changed }"
          >
            <th scope="row">
              {{ row.name }}
              <button
                class="key"
                :title="t('parameters.copy')"
                :aria-label="t('parameters.copy') + ' ' + row.key"
                @click="copy(row.key)"
              >
                <code>{{ row.key }}</code><Icon
                  name="Copy"
                  :size="13"
                />
              </button>
            </th>
            <td>
              <input
                v-if="row.set && typeof row.initial === 'boolean'"
                type="checkbox"
                :aria-label="row.name"
                :checked="row.value"
                @change="row.set($event.target.checked)"
              />
              <select
                v-else-if="row.choices"
                :aria-label="row.name"
                :value="row.value"
                @change="row.set(row.choices[$event.target.selectedIndex])"
              >
                <option
                  v-for="v in row.choices"
                  :key="v"
                  :value="v"
                >
                  {{ display(row, v) }}
                </option>
              </select>
              <input
                v-else-if="row.set && row.range"
                type="number"
                :value="row.value"
                :aria-label="row.name"
                :aria-invalid="!valid(row)"
                :min="row.range.min"
                :max="row.range.max"
                :step="row.range.step ?? 1"
                @input="
                  row.set(
                    $event.target.value === ''
                      ? ''
                      : $event.target.valueAsNumber,
                  )
                "
              />
              <input
                v-else-if="row.color"
                type="text"
                :value="row.value"
                :aria-label="row.name"
                :aria-invalid="!valid(row)"
                maxlength="9"
                @input="row.set($event.target.value)"
              />
              <details v-else-if="typeof row.value === 'object'">
                <summary>{{ t('parameters.details') }}</summary>
                {{ display(row, row.value) }}
              </details>
              <span v-else>{{ display(row, row.value) }}</span>
              <small :title="range(row)">{{ range(row) }}</small>
            </td>
            <td>
              <details v-if="typeof row.initial === 'object'">
                <summary>{{ t('parameters.details') }}</summary>
                {{ display(row, row.initial) }}
              </details>
              <span v-else>{{ display(row, row.initial) }}</span>
            </td>
            <td>
              <span :class="{ pending: row.pending }">{{ source(row) }}</span>
              <small v-if="row.restart">{{ t('parameters.restart') }}</small>
              <button
                v-if="row.section && !row.set"
                class="link"
                @click="emit('section', row.section)"
              >
                {{ t(row.section) }}
                <Icon
                  name="ChevronRight"
                  :size="13"
                />
              </button>
            </td>
            <td>
              <button
                v-if="row.reset"
                class="icon-button"
                :disabled="!row.changed"
                :title="t('display.reset')"
                :aria-label="t('display.reset') + ' ' + row.key"
                @click="row.reset()"
              >
                <Icon
                  name="Undo2"
                  :size="16"
                />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="!visible.length">{{ t('parameters.empty') }}</p>
    </div>
  </div>
</template>
<style scoped>
.parameters {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  height: 100%;
  padding: 16px;
  font-size: 0.8125rem;
  gap: 10px;
}
.filters,
label,
.key,
.link {
  display: flex;
  align-items: center;
  gap: 6px;
}
.filters {
  flex-wrap: wrap;
  gap: 12px;
}
h3 {
  width: 100%;
  margin: 0;
  font-size: 1.0625rem;
}
h3 small {
  display: inline;
  margin-left: 6px;
}
input[type='search'] {
  flex: 1;
  min-width: 145px;
}
input:not([type='checkbox']),
select {
  padding: 5px 7px;
  min-height: 30px;
}
.parameter-scroll {
  overflow: auto;
  min-height: 0;
  border: 1px solid var(--line);
  border-radius: 7px;
}
table {
  width: 100%;
  min-width: 650px;
  table-layout: fixed;
  border-spacing: 0;
  border-collapse: separate;
}
th,
td {
  text-align: left;
  padding: 9px 7px;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
}
thead th {
  background: var(--panel);
  position: sticky;
  top: 0;
  z-index: 1;
  font-weight: 600;
}
thead th:first-child {
  width: 32%;
}
thead th:nth-child(2) {
  width: 23%;
}
thead th:last-child {
  width: 44px;
  text-align: center;
}
td input:not([type='checkbox']),
select {
  width: 100%;
  font-size: inherit;
}
td input[aria-invalid='true'] {
  border-color: var(--theme-ink-ec9b98);
}
.changed th {
  box-shadow: inset 3px 0 var(--green);
}
tbody tr:hover {
  background: color-mix(in srgb, var(--green) 6%, transparent);
}
small,
p,
.key {
  font-size: 0.75rem;
  color: var(--muted);
  margin: 0;
}
small,
.key,
.link {
  display: block;
  margin-top: 4px;
}
.key,
.link {
  display: flex;
  padding: 0;
  max-width: 100%;
  text-align: left;
}
code {
  font: 0.72rem var(--mono);
  white-space: normal;
  overflow-wrap: anywhere;
}
.key:hover,
.link,
.pending,
summary {
  color: var(--green);
}
summary {
  cursor: pointer;
}
td small {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.parameter-scroll p {
  padding: 18px;
}
@media (max-width: 700px) {
  .parameters {
    height: 65dvh;
  }
}
</style>
