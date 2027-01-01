<script setup>
import { t } from '../preferences';
import Icon from './AppIcon.vue';
const props = defineProps({
  kind: String,
  items: { type: Array, default: () => [] },
});
const emit = defineEmits(['open']);
function open(item) {
  emit('open', {
    schema: item.schema,
    name: item.objectName ?? item.name,
    type: props.kind === 'triggers' ? 'TRIGGER' : 'INDEX',
  });
}
</script>
<template>
  <div
    v-if="!items.length"
    class="result-empty"
  >
    <Icon
      :name="kind === 'triggers' ? 'Zap' : 'KeyRound'"
      :size="30"
    />
    <p>
      {{
        t(kind === 'triggers' ? 'explorer.noTriggers' : 'explorer.noIndexes')
      }}
    </p>
  </div>
  <div
    v-else
    class="table-scroll table-objects"
  >
    <table class="result-table table-objects-table">
      <thead>
        <tr>
          <th>{{ t('explorer.objectName') }}</th>
          <th>{{ t('explorer.schema') }}</th>
          <th>{{ t('explorer.objectStatus') }}</th>
          <template v-if="kind === 'triggers'"
            ><th>{{ t('explorer.triggerTiming') }}</th>
            <th>{{ t('explorer.triggerEvent') }}</th></template
          ><template v-else
            ><th>{{ t('explorer.indexType') }}</th>
            <th>{{ t('explorer.indexUnique') }}</th>
            <th>{{ t('explorer.indexPrimaryKey') }}</th>
            <th>{{ t('explorer.indexColumns') }}</th></template
          >
          <th>{{ t('explorer.definition') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="item in items"
          :key="JSON.stringify([item.schema, item.name])"
        >
          <td>
            <button
              v-if="item.canOpenDefinition !== false"
              class="table-object-link"
              @click="open(item)"
            >
              {{ item.name }}</button><span v-else>{{ item.name }}</span>
          </td>
          <td>{{ item.schema }}</td>
          <td>{{ item.status || '—' }}</td>
          <template v-if="kind === 'triggers'"
            ><td>{{ item.timing || '—' }}</td>
            <td>{{ item.event || '—' }}</td></template
          ><template v-else
            ><td>{{ item.kind || '—' }}</td>
            <td>{{ t(item.unique ? 'common.yes' : 'common.no') }}</td>
            <td>{{ t(item.primaryKey ? 'common.yes' : 'common.no') }}</td>
            <td class="index-columns">
              {{ item.columns?.join(', ') || '—' }}
            </td></template
          >
          <td>
            <button
              v-if="item.canOpenDefinition !== false"
              class="icon-button"
              :aria-label="
                t('explorer.openRelatedDefinition', { name: item.name })
              "
              @click="open(item)"
            >
              <Icon
                name="ArrowUpRight"
                :size="15"
              /></button
            ><span
              v-else
              class="muted"
              >{{ t('explorer.implicitIndex') }}</span
            >
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
