<script setup>
import { ref, onMounted } from 'vue';
import { t, messageText } from '../preferences';
import { api } from '../api';
const props = defineProps({ group: Object });
const emit = defineEmits(['close', 'saved']);
const dialog = ref(null),
  name = ref(props.group?.name || ''),
  saving = ref(false),
  error = ref('');
onMounted(() => dialog.value.showModal());
async function save() {
  saving.value = true;
  error.value = '';
  try {
    await api(`/database-groups${props.group ? '/' + props.group.id : ''}`, {
      method: props.group ? 'PUT' : 'POST',
      body: { name: name.value },
    });
    emit('saved');
  } catch (cause) {
    error.value = cause.message;
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="modal connection-modal"
    aria-labelledby="database-group-title"
    @cancel.prevent="!saving && emit('close')"
  >
    <h2 id="database-group-title">
      {{ t(group ? 'groups.edit' : 'groups.new') }}
    </h2>
    <form @submit.prevent="save">
      <label class="field"
        >{{ t('groups.name') }}
        <input
          v-model="name"
          required
          maxlength="80"
          autofocus
        />
      </label>
      <p
        v-if="error"
        class="error-message"
        role="alert"
      >
        {{ messageText(error) }}
      </p>
      <footer class="modal-footer">
        <button
          type="button"
          class="button secondary"
          :disabled="saving"
          @click="emit('close')"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          class="button primary"
          :disabled="saving"
        >
          {{ t(saving ? 'connection.saving' : 'groups.save') }}
        </button>
      </footer>
    </form>
  </dialog>
</template>
