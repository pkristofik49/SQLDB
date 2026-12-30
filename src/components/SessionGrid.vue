<script setup>
import { computed, ref, watch } from 'vue';
import { t, locale } from '../preferences';
import { columnTitle, gridKeys } from '../session-columns';
import Icon from './AppIcon.vue';

const props = defineProps({
  rows: Array,
  engine: String,
  groupBy: String,
  selected: Object,
  overview: Boolean,
  layout: Array,
  checked: Set,
  identify: Function,
});
const emit = defineEmits(['select', 'inspect', 'check']);
const order = ref('');
const descending = ref(false);
const closed = ref(new Set());
const limit = ref(200);
function value(row, key) {
  const text = row[key];
  if (Array.isArray(text)) return text.join(', ') || '—';
  return text === '' || text == null ? '—' : String(text);
}
const columns = computed(() => {
  const keys = props.layout ?? gridKeys(props.rows[0], props.engine);
  return keys.length > 1 ? keys.filter((key) => key !== props.groupBy) : keys;
});
const checkedCount = computed(() =>
  props.checked
    ? props.rows.filter((row) => props.checked.has(props.identify(row))).length
    : 0,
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
            v-if="checked"
            class="session-check"
          >
            <input
              type="checkbox"
              :aria-label="t('monitor.checkAll')"
              :checked="checkedCount === rows.length"
              :indeterminate="checkedCount > 0 && checkedCount < rows.length"
              @change="emit('check', rows, $event.target.checked)"
            />
          </th>
          <th
            v-for="key in columns"
            :key="key"
            :aria-sort="
              order === key ? (descending ? 'descending' : 'ascending') : 'none'
            "
          >
            <button @click="sort(key)">
              {{ columnTitle(key, engine) }}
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
            <td :colspan="columns.length + (checked ? 1 : 0)">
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
            @keydown.enter.self.prevent="overview && emit('select', item.row)"
          >
            <td
              v-if="checked"
              class="session-check"
              @click.stop
            >
              <input
                type="checkbox"
                :aria-label="
                  t('monitor.check', { id: item.row.sid ?? item.row.username })
                "
                :checked="checked.has(identify(item.row))"
                @change="emit('check', [item.row], $event.target.checked)"
              />
            </td>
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
              <button
                v-if="engine === 'oracle' && key === 'sql_id' && item.row[key]"
                class="sql-id-link"
                @click.stop="emit('inspect', item.row[key])"
              >
                {{ item.row[key] }}
              </button>
              <template v-else>{{ value(item.row, key) }}</template>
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
