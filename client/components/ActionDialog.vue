<script setup>
import { onMounted, ref } from 'vue';
import { t } from '../preferences';
import Icon from './AppIcon.vue';

const props = defineProps({ request: { type: Object, required: true } });
const dialog = ref(null);
const field = ref(null);
const value = ref(props.request.initial ?? '');
const pending = ref(false);
const title = props.request.label
  ? props.request.action
  : props.request.validate
    ? 'export.insert'
    : 'dialog.confirm';
const error = ref('');
let answer = null;

onMounted(() => {
  dialog.value.showModal();
  field.value?.select();
});

async function submit() {
  if (pending.value) return;
  if (props.request.validate) {
    pending.value = true;
    try {
      error.value = await props.request.validate(value.value);
    } finally {
      pending.value = false;
    }
    if (error.value) {
      field.value.focus();
      return;
    }
    answer = value.value;
  } else {
    answer = true;
  }
  dialog.value.close();
}
</script>

<template>
  <dialog
    ref="dialog"
    class="modal action-dialog"
    aria-labelledby="question-title"
    aria-describedby="action-message"
    @cancel="pending && $event.preventDefault()"
    @close="request.finish(answer)"
  >
    <header class="modal-heading">
      <Icon
        v-if="request.danger"
        name="CircleAlert"
        :size="21"
      />
      <h2 id="question-title">
        {{ t(title) }}
      </h2>
      <button
        :disabled="pending"
        class="icon-button"
        :aria-label="t('common.close')"
        @click="dialog.close()"
      >
        <Icon
          name="X"
          :size="18"
        />
      </button>
    </header>
    <form @submit.prevent="submit">
      <p id="action-message">{{ request.message }}</p>
      <label
        v-if="request.validate"
        class="field"
      >
        {{ t(request.label || 'dialog.table') }}
        <input
          ref="field"
          v-model="value"
          :readonly="pending"
          autofocus
          autocomplete="off"
          :aria-invalid="!!error"
          @input="error = ''"
        />
      </label>
      <p
        v-if="error"
        class="error-message"
        role="alert"
      >
        {{ error }}
      </p>
      <footer class="modal-footer">
        <button
          :disabled="pending"
          type="button"
          class="button secondary"
          :autofocus="!request.validate"
          @click="dialog.close()"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          :disabled="pending"
          class="button primary"
          :class="{ destructive: request.danger }"
          type="submit"
        >
          {{ t(request.action) }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.action-dialog {
  width: fit-content;
  min-width: min(490px, 100vw - 32px);
}
.modal-heading {
  gap: 10px;
  color: var(--theme-ink-ec9b98, #ec9b98);
}
.modal-heading h2 {
  color: var(--theme-ink-d2dfd5, #d2dfd5);
  margin: 0 auto 0 0;
  font-size: 1.25rem;
}
#action-message {
  max-width: 48ch;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.6;
  max-height: 42dvh;
  overflow: auto;
}
</style>
