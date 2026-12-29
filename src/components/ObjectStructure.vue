<script setup>
import { t } from '../preferences';
import Icon from './AppIcon.vue';
defineProps({
  columns: { type: Array, default: () => [] },
  comment: String,
  commentsSupported: { type: Boolean, default: true },
});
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
              class="structure-position"
              scope="col"
            >
              {{ t('explorer.columnPosition') }}
            </th>
            <th
              class="structure-key"
              scope="col"
            >
              {{ t('explorer.key') }}
            </th>
            <th>{{ t('explorer.column') }}</th>
            <th>{{ t('explorer.dataType') }}</th>
            <th>{{ t('explorer.nullable') }}</th>
            <th>{{ t('explorer.defaultValue') }}</th>
            <th v-if="commentsSupported">{{ t('explorer.columnComment') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(column, index) in columns"
            :key="column.name"
          >
            <td class="structure-position">
              {{ column.position ?? index + 1 }}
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
