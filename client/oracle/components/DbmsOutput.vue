<script setup>
import { computed } from 'vue';
import { t } from '../../preferences';
import Icon from '../../components/AppIcon.vue';

const props = defineProps({ output: Object, busy: Boolean });
const emit = defineEmits(['clear', 'notify']);
const text = computed(() => props.output.lines.join('\n'));
async function copy() {
  try {
    await navigator.clipboard.writeText(text.value);
    emit('notify', 'export.copied');
  } catch {
    emit('notify', 'explorer.copyUnavailable');
  }
}
</script>
<template>
  <section
    class="dbms-output"
    :aria-label="t('results.dbmsOutput')"
  >
    <header v-if="output.lines.length || output.error">
      <span
        v-if="output.error"
        role="alert"
        >{{ output.error }}</span
      >
      <span
        v-if="output.truncated"
        role="status"
        >{{ t('results.outputLimit') }}</span
      >
      <div class="spacer"></div>
      <button
        class="icon-button"
        :title="t('common.copy')"
        :aria-label="t('common.copy')"
        :disabled="!output.lines.length"
        @click="copy"
      >
        <Icon
          name="Copy"
          :size="15"
        />
      </button>
      <button
        class="icon-button"
        :title="t('results.clearOutput')"
        :aria-label="t('results.clearOutput')"
        :disabled="busy"
        @click="emit('clear')"
      >
        <Icon
          name="Trash2"
          :size="15"
        />
      </button>
    </header>
    <pre
      v-if="output.lines.length"
      tabindex="0"
      >{{ text }}</pre>
    <div
      v-else-if="!output.error"
      class="result-empty"
    >
      <Icon
        name="Terminal"
        :size="23"
      />
      <p>{{ t(busy ? 'results.running' : 'results.outputEmpty') }}</p>
    </div>
  </section>
</template>
<style scoped>
.dbms-output {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background: var(--sql-background);
}
header {
  display: flex;
  align-items: center;
  padding: 3px 10px;
  gap: 6px;
  color: var(--theme-ink-dfa878);
  font-size: 0.75rem;
  border-bottom: 1px solid var(--line);
}
pre {
  margin: 0;
  padding: 10px 14px;
  flex: 1;
  overflow: auto;
  font: var(--sql-font-size) / var(--sql-leading, 1.5) var(--mono);
  font-weight: var(--sql-text-weight);
  font-style: var(--sql-text-style);
  color: var(--sql-text);
}
</style>
