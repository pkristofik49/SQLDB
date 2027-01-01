<script setup>
import { computed } from 'vue';
import Icon from './AppIcon.vue';
import { t } from '../preferences';

const props = defineProps({ name: String, busy: Boolean, loading: Boolean });
defineEmits(['refresh']);
const label = computed(() =>
  t('explorer.refreshSchema', { schema: props.name }),
);
</script>
<template>
  <button
    class="icon-button schema-refresh"
    :aria-label="label"
    :title="label"
    :disabled="busy"
    @click="$emit('refresh')"
  >
    <Icon
      name="RefreshCw"
      :size="14"
      :class="{ spinning: loading }"
    />
  </button>
</template>
<style scoped>
.schema-refresh {
  width: 24px;
  height: 24px;
}
</style>
