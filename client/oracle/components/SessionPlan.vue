<script setup>
import { t } from '../../preferences';

defineProps({ rows: Array });
defineEmits(['inspect']);
const headings = [
  'monitor.planOperation',
  'monitor.planObject',
  'monitor.planCost',
  'monitor.planRows',
  'monitor.planBytes',
  'monitor.planAccess',
  'monitor.planFilter',
];
</script>

<template>
  <div
    v-if="rows.length"
    class="session-grid session-plan"
  >
    <table class="result-table">
      <caption>
        SQL_ID
        <button
          class="sql-id-link"
          @click="$emit('inspect', rows[0].sql_id)"
        >
          {{ rows[0].sql_id }}
        </button>
        ·
        <span>CHILD_NUMBER {{ rows[0].child_number }}</span>
        ·
        <span>PLAN_HASH_VALUE {{ rows[0].plan_hash_value }}</span>
      </caption>
      <thead>
        <tr>
          <th>ID</th>
          <th
            v-for="name in headings"
            :key="name"
          >
            {{ t(name) }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="step in rows"
          :key="step.id"
        >
          <td>{{ step.id }}</td>
          <td>
            <span :style="{ paddingLeft: (step.depth || 0) * 2 + 'ch' }">
              {{ step.operation }} {{ step.options }}
            </span>
          </td>
          <td>
            {{
              [step.object_owner, step.object_name].filter(Boolean).join('.')
            }}
          </td>
          <td>{{ step.cost }}</td>
          <td>{{ step.cardinality }}</td>
          <td>{{ step.bytes }}</td>
          <td>{{ step.access_predicates }}</td>
          <td>{{ step.filter_predicates }}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <p
    v-else
    class="monitor-message"
  >
    {{ t('monitor.noPlan') }}
  </p>
</template>

<style scoped>
caption {
  color: var(--muted);
  text-align: left;
  padding: 4px 8px;
}
.session-plan td {
  max-width: none;
  vertical-align: top;
}
td:first-child,
td:nth-child(n + 4):nth-child(-n + 6) {
  text-align: right;
}
.session-plan td:nth-child(n + 7) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  min-width: 24ch;
  max-width: 60ch;
}
</style>
