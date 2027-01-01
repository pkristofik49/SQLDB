<script setup>
import { computed } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({
  icon: String,
  label: String,
  hint: String,
  unavailable: String,
  asSwitch: Boolean,
});
const enabled = defineModel({ type: Boolean, required: true });
function change({ target }) {
  const next = target.checked;
  // The parent can reject a change while a transaction is open.
  target.checked = enabled.value;
  enabled.value = next;
}
const title = computed(() => {
  const state = t(enabled.value ? 'editor.toggleOn' : 'editor.toggleOff');
  return [props.label, state, props.unavailable || props.hint]
    .filter(Boolean)
    .join(' · ');
});
</script>

<template>
  <label
    class="editor-toggle"
    :title="title"
  >
    <input
      :checked="enabled"
      @change="change"
      type="checkbox"
      :role="asSwitch ? 'switch' : undefined"
      :aria-label="label"
      :aria-description="unavailable || hint"
      :disabled="!!unavailable"
    />
    <Icon
      :name="icon"
      :size="17"
    />
  </label>
</template>

<style scoped>
.editor-toggle {
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 5px;
  color: var(--muted);
  cursor: pointer;
}
.editor-toggle input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  opacity: 0;
  cursor: inherit;
}
.editor-toggle:has(:checked) {
  color: var(--green);
  background: color-mix(in srgb, currentColor 15%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 45%, transparent);
}
.editor-toggle:has(:checked)::after {
  content: '';
  position: absolute;
  bottom: 2px;
  right: 2px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  pointer-events: none;
}
.editor-toggle:has(:enabled):hover {
  background: color-mix(in srgb, currentColor 23%, transparent);
}
.editor-toggle:has(:focus-visible) {
  outline: 2px solid var(--green);
}
.editor-toggle:has(:disabled) {
  color: var(--muted);
  opacity: 0.48;
  cursor: not-allowed;
}
.editor-toggle input:disabled {
  pointer-events: none;
}
</style>
