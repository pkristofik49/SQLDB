<script setup>
import { computed, ref, watch } from 'vue';
import { t, locale } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({
  rows: Array,
  engine: String,
  groupBy: String,
  selected: Object,
  overview: Boolean,
});
defineEmits(['select']);
const order = ref('');
const descending = ref(false);
const closed = ref(new Set());
const limit = ref(200);
const translated = new Set([
  'username',
  'schemaname',
  'status',
  'machine',
  'osuser',
  'program',
  'type',
  'server',
  'terminal',
  'event',
  'mode',
  'database',
]);
function heading(key) {
  if (key === 'sid') return props.engine === 'postgres' ? 'PID' : 'SID';
  if (key === 'serial_no') return 'Serial#';
  if (key === 'username' && props.engine === 'sqlite')
    return t('monitor.localAccount');
  return translated.has(key) ? t(`monitor.${key}`) : key.toUpperCase();
}
function value(row, key) {
  const text = row[key];
  if (Array.isArray(text)) return text.join(', ') || '—';
  return text === '' || text == null ? '—' : String(text);
}
const columns = computed(() =>
  Object.keys(props.rows[0] ?? {}).filter(
    (key) =>
      key !== props.groupBy &&
      !(key === 'serial_no' && props.engine === 'postgres'),
  ),
);
const sorted = computed(() => {
  const key = order.value;
  if (!key) return props.rows;
  const collator = new Intl.Collator(locale.value, {
    numeric: true,
    sensitivity: 'base',
  });
  return [...props.rows].sort(
    (a, b) =>
      collator.compare(value(a, key), value(b, key)) *
      (descending.value ? -1 : 1),
  );
});
const groups = computed(() => {
  const map = new Map();
  for (const row of sorted.value) {
    const name = props.groupBy ? row[props.groupBy] || '' : '';
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(row);
  }
  return [...map.entries()].sort(([a], [b]) =>
    a.localeCompare(b, locale.value),
  );
});
const visible = computed(() => {
  let remain = limit.value;
  const items = [];
  for (const [name, rows] of groups.value) {
    if (props.groupBy) {
      items.push({ name, count: rows.length });
      if (closed.value.has(name)) continue;
    }
    for (const row of rows) {
      if (!remain--) return { items, more: true };
      items.push({ row });
    }
  }
  return { items, more: false };
});
function sort(key) {
  descending.value = order.value === key && !descending.value;
  order.value = key;
}
function toggle(name) {
  if (closed.value.has(name)) closed.value.delete(name);
  else closed.value.add(name);
}
const allClosed = computed(() =>
  groups.value.every(([name]) => closed.value.has(name)),
);
function toggleAll() {
  closed.value = allClosed.value
    ? new Set()
    : new Set(groups.value.map(([name]) => name));
}
defineExpose({ allClosed, toggleAll });
watch(
  () => props.groupBy,
  (key) => {
    closed.value.clear();
    if (order.value === key) order.value = '';
  },
);
</script>

<template>
  <div class="session-grid">
    <table class="result-table">
      <thead>
        <tr>
          <th
            v-for="key in columns"
            :key="key"
            :aria-sort="
              order === key ? (descending ? 'descending' : 'ascending') : 'none'
            "
          >
            <button @click="sort(key)">
              {{ heading(key) }}
              <Icon
                :name="
                  order !== key
                    ? 'ArrowUpDown'
                    : descending
                      ? 'ChevronDown'
                      : 'ChevronUp'
                "
                :class="{ sorted: order === key }"
                :size="12"
              />
            </button>
          </th>
        </tr>
      </thead>
      <tbody>
        <template
          v-for="(item, index) in visible.items"
          :key="index"
        >
          <tr
            v-if="!item.row"
            class="session-group"
          >
            <td :colspan="columns.length">
              <button
                :aria-expanded="!closed.has(item.name)"
                @click="toggle(item.name)"
              >
                <Icon
                  :name="closed.has(item.name) ? 'ChevronRight' : 'ChevronDown'"
                  :size="13"
                />
                {{ item.name || t(`monitor.missing.${groupBy}`) }}
                <span>{{ item.count }}</span>
              </button>
            </td>
          </tr>
          <tr
            v-else
            :class="{ 'session-row': overview, chosen: item.row === selected }"
            :tabindex="overview ? 0 : undefined"
            :aria-selected="overview ? item.row === selected : undefined"
            @click="overview && $emit('select', item.row)"
            @keydown.enter.prevent="overview && $emit('select', item.row)"
          >
            <td
              v-for="key in columns"
              :key="key"
              :title="value(item.row, key)"
            >
              <i
                v-if="key === 'status'"
                :class="
                  engine === 'sqlite' ||
                  String(item.row.status).toLowerCase() === 'active'
                    ? 'live-dot'
                    : 'disconnected-dot'
                "
              ></i>
              {{ value(item.row, key) }}
            </td>
          </tr>
        </template>
      </tbody>
    </table>
    <button
      v-if="visible.more"
      class="button subtle compact"
      @click="limit += 200"
    >
      {{ t('monitor.more') }}
    </button>
  </div>
</template>
