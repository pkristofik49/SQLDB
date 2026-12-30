<script setup>
import { computed } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({
  name: String,
  database: Boolean,
  connected: Boolean,
  pending: Boolean,
  disabled: Boolean,
});
defineEmits(['connect', 'disconnect']);
const action = computed(() => (props.connected ? 'disconnect' : 'connect'));
const label = computed(() => {
  const key = props.database
    ? `hierarchy.${action.value}All`
    : `connections.${action.value}Named`;
  return t(key, { name: props.name });
});
</script>
<template>
  <button
    class="icon-button connection-toggle"
    :class="(database ? 'database-' : 'account-') + action"
    :title="label"
    :aria-label="label"
    :disabled="disabled || pending"
    @click="$emit(action)"
  >
    <Icon
      :name="pending ? 'LoaderCircle' : connected ? 'Unplug' : 'Plug'"
      :class="{ spinning: pending }"
      :size="14"
    />
  </button>
</template>
