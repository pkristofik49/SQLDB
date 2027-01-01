<script setup>
import { ref, computed, watch } from 'vue';
import { t, locale } from '../preferences';
import Icon from './AppIcon.vue';
const props = defineProps({
  columns: { type: Array, default: () => [] },
  comment: String,
  commentsSupported: { type: Boolean, default: true },
});
const sortKey = ref('position'),
  direction = ref(1);
const headers = computed(() => [
  {
    key: 'position',
    label: 'explorer.columnPosition',
    className: 'structure-position',
  },
  { key: 'primaryKey', label: 'explorer.key', className: 'structure-key' },
  { key: 'name', label: 'explorer.column' },
  { key: 'type', label: 'explorer.dataType' },
  { key: 'nullable', label: 'explorer.nullable' },
  { key: 'defaultValue', label: 'explorer.defaultValue' },
  ...(props.commentsSupported
    ? [{ key: 'comment', label: 'explorer.columnComment' }]
    : []),
]);
const sortedColumns = computed(() => {
  const collator = new Intl.Collator(locale.value, { numeric: true });
  return props.columns
    .map((column, index) => ({
      ...column,
      position: column.position ?? index + 1,
      primaryKey: !!column.primaryKey,
    }))
    .sort((a, b) => {
      const av = a[sortKey.value],
        bv = b[sortKey.value];
      if (av === bv) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const numeric =
        (typeof av === 'number' && typeof bv === 'number') ||
        (typeof av === 'boolean' && typeof bv === 'boolean');
      return (
        direction.value *
        (numeric
          ? Number(av) - Number(bv)
          : collator.compare(String(av), String(bv)))
      );
    });
});
function sort(key) {
  direction.value = sortKey.value === key ? -direction.value : 1;
  sortKey.value = key;
}
watch(
  () => props.columns,
  () => {
    sortKey.value = 'position';
    direction.value = 1;
  },
);
</script>
<template>
  <div class="object-structure">
    <section
      v-if="commentsSupported"
      class="object-comment"
      :aria-label="t('explorer.objectComment')"
    >
      <h3>{{ t('explorer.objectComment') }}</h3>
      <p :class="{ muted: !comment }">
        {{ comment || t('explorer.noComment') }}
      </p>
    </section>
    <div
      v-if="columns.length"
      class="table-scroll"
    >
      <table class="result-table structure-table">
        <thead>
          <tr>
            <th
              v-for="header in headers"
              :key="header.key"
              :class="header.className"
              scope="col"
              :aria-sort="
                sortKey === header.key
                  ? direction === 1
                    ? 'ascending'
                    : 'descending'
                  : 'none'
              "
            >
              <button
                :title="
                  t(
                    sortKey === header.key && direction === 1
                      ? 'explorer.sortDescending'
                      : 'explorer.sortAscending',
                    { column: t(header.label) },
                  )
                "
                @click="sort(header.key)"
              >
                {{ t(header.label) }}
                <Icon
                  :name="sortKey === header.key ? 'ChevronDown' : 'ArrowUpDown'"
                  :size="12"
                  :class="{
                    sorted: sortKey === header.key,
                    'sort-ascending': sortKey === header.key && direction === 1,
                  }"
                />
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="column in sortedColumns"
            :key="column.name"
          >
            <td class="structure-position">
              {{ column.position }}
            </td>
            <td class="structure-key">
              <span
                v-if="column.primaryKey"
                role="img"
                :aria-label="t('explorer.indexPrimaryKey')"
                :title="t('explorer.indexPrimaryKey')"
              >
                <Icon
                  name="KeyRound"
                  :size="13"
                  class="key-icon"
                />
              </span>
            </td>
            <td>{{ column.name }}</td>
            <td class="type-value">{{ column.type }}</td>
            <td>
              <span
                :class="['nullable-badge', { required: !column.nullable }]"
                >{{ column.nullable ? 'NULL' : 'NOT NULL' }}</span
              >
            </td>
            <td :class="{ 'null-cell': column.defaultValue == null }">
              {{ column.defaultValue ?? '—' }}
            </td>
            <td
              v-if="commentsSupported"
              class="column-comment"
              :class="{ 'null-cell': !column.comment }"
            >
              {{ column.comment || '—' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div
      v-else
      class="result-empty"
    >
      <p>{{ t('explorer.noColumns') }}</p>
    </div>
  </div>
</template>
