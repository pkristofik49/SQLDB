<script setup>
import { ref, onMounted } from 'vue';
import { t, messageText } from '../preferences';
import { api } from '../api';
const props = defineProps({ user: Object, proxy: Object });
const emit = defineEmits(['close', 'saved']);
const dialog = ref(null),
  schemas = ref(props.proxy?.proxySchema ?? ''),
  saving = ref(false),
  error = ref('');
onMounted(() => dialog.value.showModal());
async function save() {
  saving.value = true;
  error.value = '';
  try {
    const path = `/connections/${props.user.id}/proxies`;
    const result = props.proxy
      ? await api(`${path}/${props.proxy.id}`, {
          method: 'PUT',
          body: { schema: schemas.value.trim() },
        })
      : await api(path, {
          method: 'POST',
          body: {
            schemas: schemas.value
              .split(/\r?\n/)
              .map((item) => item.trim())
              .filter(Boolean),
          },
        });
    emit('saved', result);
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
    aria-labelledby="proxy-title"
    @cancel.prevent="!saving && emit('close')"
  >
    <h2 id="proxy-title">
      {{ t(proxy ? 'hierarchy.proxyEdit' : 'hierarchy.proxyNew') }}
    </h2>
    <p class="muted">{{ user.databaseName }} · {{ user.username }}</p>
    <p class="field-help">
      {{ t(proxy ? 'hierarchy.proxyEditHelp' : 'hierarchy.proxyHelp') }}
    </p>
    <form @submit.prevent="save">
      <label
        v-if="proxy"
        class="field"
      >
        {{ t('hierarchy.proxySchema') }}
        <input
          v-model="schemas"
          required
          maxlength="128"
          autofocus
        />
      </label>
      <label
        v-else
        class="field"
        >{{ t('hierarchy.schemas') }}
        <textarea
          v-model="schemas"
          required
          rows="8"
          maxlength="26000"
          autofocus
          placeholder="HR&#10;SALES&#10;REPORTING"
        ></textarea>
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
          {{
            t(
              saving
                ? 'connection.saving'
                : proxy
                  ? 'hierarchy.proxyUpdate'
                  : 'hierarchy.proxySave',
            )
          }}
        </button>
      </footer>
    </form>
  </dialog>
</template>
