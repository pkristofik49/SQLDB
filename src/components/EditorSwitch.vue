<script setup>
defineProps({ label: String, hint: String, disabled: Boolean });
const enabled = defineModel({ type: Boolean, required: true });
</script>

<template>
  <label
    class="editor-switch"
    :title="hint || label"
  >
    <span class="switch">
      <input
        v-model="enabled"
        role="switch"
        type="checkbox"
        :aria-label="label"
        :disabled="disabled"
      />
      <span></span>
    </span>
    <span>{{ label }}</span>
  </label>
</template>
