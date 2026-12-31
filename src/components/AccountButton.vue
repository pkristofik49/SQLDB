<script setup>
const props = defineProps({
  accountId: { type: String, required: true },
  projectId: { type: String, default: '' },
});
const selection = defineModel({ type: Object });
const emit = defineEmits(['activate']);

function select(event) {
  selection.value = { id: props.accountId, project: props.projectId };
  // Keyboard and assistive activation have no pointer click count.
  if (event.detail === 0) emit('activate');
}
</script>

<template>
  <button
    type="button"
    :aria-pressed="
      selection?.id === accountId && selection?.project === projectId
    "
    @click="select"
    @dblclick="emit('activate')"
  >
    <slot />
  </button>
</template>
