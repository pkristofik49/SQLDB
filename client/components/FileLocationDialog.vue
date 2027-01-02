<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../api';
import { t, messageText } from '../preferences';
import DirectoryPicker from './DirectoryPicker.vue';
import Icon from './AppIcon.vue';

const emit = defineEmits(['close', 'added']);
const dialog = ref(null);
const name = ref('');
const path = ref('');
const picking = ref(false);
const busy = ref(false);
const error = ref('');

onMounted(() => dialog.value.showModal());
function choose(folder) {
  path.value = folder;
  picking.value = false;
  error.value = '';
}
async function submit() {
  if (busy.value) return;
  busy.value = true;
  try {
    const location = await api('/locations', {
      method: 'POST',
      body: { name: name.value, path: path.value },
    });
    emit('added', location);
  } catch (cause) {
    error.value = cause.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="modal"
    aria-labelledby="file-location-title"
    @cancel.prevent="!busy && emit('close')"
  >
    <header class="modal-heading">
      <h2 id="file-location-title">{{ t('fileLocations.add') }}</h2>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        :disabled="busy"
        @click="emit('close')"
      >
        <Icon name="X" />
      </button>
    </header>
    <form
      @submit.prevent="submit"
      @input="error = ''"
    >
      <label class="field">
        {{ t('fileLocations.name') }}
        <input
          v-model.trim="name"
          maxlength="120"
          required
          autofocus
        />
      </label>
      <div class="field">
        <label for="location-folder">{{ t('projects.directoryPath') }}</label>
        <div class="project-directory-field">
          <input
            id="location-folder"
            v-model.trim="path"
            maxlength="4096"
            required
            spellcheck="false"
          />
          <button
            type="button"
            class="button secondary"
            :disabled="busy"
            @click="picking = true"
          >
            <Icon
              name="FolderOpen"
              :size="15"
            />
            {{ t('projects.pickDirectory') }}
          </button>
        </div>
      </div>
      <p
        v-if="error"
        role="alert"
        class="error-text"
      >
        {{ messageText(error) }}
      </p>
      <footer class="modal-footer">
        <button
          type="button"
          class="button secondary"
          :disabled="busy"
          @click="emit('close')"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          class="button primary"
          :disabled="busy || !name || !path"
        >
          {{ t('fileLocations.add') }}
        </button>
      </footer>
    </form>
  </dialog>
  <DirectoryPicker
    v-if="picking"
    :initial="path"
    @select="choose"
    @close="picking = false"
  />
</template>
