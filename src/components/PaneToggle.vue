<script setup>
import { computed } from 'vue';
import Icon from './AppIcon.vue';

const collapsed = defineModel({ type: Boolean, required: true });
const props = defineProps({ expandLabel: String, collapseLabel: String });
const label = computed(() =>
  collapsed.value ? props.expandLabel : props.collapseLabel,
);
</script>

<template>
  <button
    type="button"
    class="icon-button pane-toggle"
    :title="label"
    :aria-label="label"
    :aria-expanded="!collapsed"
    @click="collapsed = !collapsed"
  >
    <Icon
      :name="collapsed ? 'ChevronDown' : 'ChevronUp'"
      :size="17"
    />
  </button>
</template>
