<script setup>
import { computed, inject } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({
  name: String,
  engine: String,
  database: Boolean,
  connected: Boolean,
  pending: Boolean,
  disabled: Boolean,
});
defineEmits(['connect', 'disconnect']);
const disabledEngines = inject('disabledEngines', null);
const blocked = computed(
  () => !props.connected && disabledEngines?.value.includes(props.engine),
);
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
    :title="blocked ? t('error.engineDisabled') : label"
    :aria-label="label"
    :disabled="disabled || pending || blocked"
    @click="$emit(action)"
  >
    <Icon
      :name="pending ? 'LoaderCircle' : connected ? 'Unplug' : 'Plug'"
      :class="{ spinning: pending }"
      :size="14"
    />
  </button>
</template>
