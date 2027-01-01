<script setup>
import { onMounted, ref } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({ commands: String });
const emit = defineEmits(['close']);
const dialog = ref(null);
const field = ref(null);
const feedback = ref('');
onMounted(() => dialog.value.showModal());

async function copy() {
  try {
    await navigator.clipboard.writeText(props.commands);
    feedback.value = 'monitor.commandsCopied';
  } catch {
    field.value.focus();
    field.value.select();
    feedback.value = 'explorer.copyUnavailable';
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="modal kill-session-dialog"
    aria-labelledby="commands-heading"
    @close="emit('close')"
  >
    <h2 id="commands-heading">kill_session</h2>
    <p>{{ t('monitor.commandsHint') }}</p>
    <textarea
      ref="field"
      aria-labelledby="commands-heading"
      readonly
      spellcheck="false"
      wrap="off"
      :rows="Math.min(14, Math.max(3, commands.split('\n').length))"
      :value="commands"
    ></textarea>
    <p role="status">{{ feedback ? t(feedback) : '' }}</p>
    <div class="modal-footer">
      <button
        class="button secondary modal-tools"
        @click="copy"
      >
        <Icon
          name="Copy"
          :size="15"
        />
        {{ t('common.copy') }}
      </button>
      <button
        class="button primary"
        @click="dialog.close()"
      >
        OK
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.modal.kill-session-dialog {
  width: 580px;
}
textarea {
  display: block;
  width: 100%;
  resize: vertical;
  max-height: 48dvh;
  font: var(--sql-font-size) / var(--sql-leading, 1.5) var(--mono);
  background: var(--sql-background);
  color: var(--sql-text);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 12px;
  margin: 14px 0 4px;
}
p[role='status'] {
  min-height: 1.8em;
}
.modal-footer {
  margin-top: 0;
  padding-top: 12px;
}
</style>
