<script setup>
import { useId } from 'vue';
import { Info } from '@lucide/vue';
import { t } from '../../preferences';

defineProps({ label: String, help: String });
const id = useId();
</script>
<template>
  <div class="directory-field">
    <label class="field">
      {{ label }}
      <slot />
    </label>
    <p class="field-help">{{ help }}</p>
    <button
      type="button"
      :aria-label="`${t('nav.help')} – ${label}`"
      :popovertarget="id"
    >
      <Info :size="16" />
    </button>
    <p
      :id="id"
      popover
    >
      {{ help }}
    </p>
  </div>
</template>

<style scoped>
.directory-field {
  position: relative;
}
button {
  display: none;
  position: absolute;
  top: -4px;
  right: 0;
  width: 24px;
  height: 24px;
  color: var(--green);
}
[popover] {
  max-width: min(390px, 90vw);
  margin: auto;
  padding: 14px;
  font-size: 0.875rem;
  line-height: 1.5;
  color: inherit;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 8px;
  box-shadow: 0 8px 40px #0005;
}
@media (max-width: 740px), (max-height: 590px) {
  @supports selector(:popover-open) {
    button {
      display: inline-flex;
    }
    .field-help {
      display: none;
    }
  }
}
</style>
