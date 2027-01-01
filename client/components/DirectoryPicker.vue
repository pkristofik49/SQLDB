<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { t, locale, messageText } from '../preferences';
import { api } from '../api';
import Icon from './AppIcon.vue';

const props = defineProps({ initial: String, keys: Boolean, files: Boolean });
const emit = defineEmits(['select', 'close']);
const dialog = ref(null);
const path = ref(props.initial || '');
const current = ref(null);
const loading = ref(false);
const error = ref('');
const adding = ref(false);
const saving = ref(false);
const folderName = ref('');
const folderError = ref('');
const nameInput = ref(null);
const newButton = ref(null);
const selectButton = ref(null);
const ready = computed(
  () =>
    !loading.value && !error.value && path.value === current.value?.directory,
);
const folders = computed(() => {
  const sort = new Intl.Collator(locale.value, {
    numeric: true,
    sensitivity: 'base',
  });
  return [...(current.value?.folders ?? [])].sort((a, b) =>
    sort.compare(a.name, b.name),
  );
});
let request;
async function postDirectory(url, body, timeoutMessage) {
  const controller = new AbortController();
  request = controller;
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    return await api(url, { method: 'POST', body, signal: controller.signal });
  } catch (cause) {
    if (controller.signal.aborted) throw new Error(t(timeoutMessage));
    throw cause;
  } finally {
    clearTimeout(timer);
  }
}
async function browse(target) {
  if (loading.value || adding.value) return;
  loading.value = true;
  path.value = target;
  error.value = '';
  try {
    const result = await postDirectory(
      '/projects/directories',
      {
        path: target,
        keys: props.keys || undefined,
        files: props.files || undefined,
      },
      'projects.directoryTimeout',
    );
    current.value = result;
    path.value = result.directory;
  } catch (cause) {
    error.value = cause.message;
  } finally {
    loading.value = false;
  }
}
function startFolder() {
  folderName.value = '';
  folderError.value = '';
  adding.value = true;
  nextTick(() => nameInput.value?.focus());
}
function cancelFolder() {
  if (saving.value) return;
  adding.value = false;
  nextTick(() => newButton.value?.focus());
}
async function createFolder() {
  if (!ready.value || saving.value || !folderName.value.trim()) return;
  saving.value = true;
  folderError.value = '';
  try {
    const { directory } = await postDirectory(
      '/projects/directories/create',
      { path: current.value.directory, name: folderName.value.trim() },
      'projects.folderTimeout',
    );
    adding.value = false;
    saving.value = false;
    await browse(directory);
    nextTick(() => selectButton.value?.focus());
  } catch (cause) {
    folderError.value = cause.message;
    saving.value = false;
    nextTick(() => nameInput.value?.select());
  }
}
onMounted(() => {
  dialog.value.showModal();
  browse(path.value.trim());
});
onBeforeUnmount(() => request?.abort());
</script>

<template>
  <dialog
    ref="dialog"
    class="modal directory-picker"
    aria-labelledby="directory-title"
    @cancel.prevent="adding ? cancelFolder() : emit('close')"
  >
    <header class="modal-heading">
      <h2 id="directory-title">
        {{
          t(
            files
              ? 'connection.pickFile'
              : keys
                ? 'projects.pickKey'
                : 'projects.pickDirectory',
          )
        }}
      </h2>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        :disabled="saving"
        @click="emit('close')"
      >
        <Icon name="X" />
      </button>
    </header>
    <form @submit.prevent="browse(path.trim())">
      <input
        v-model="path"
        :placeholder="t('projects.directoryPath')"
        :aria-label="t('projects.directoryPath')"
        :readonly="loading || adding"
        spellcheck="false"
        maxlength="4096"
      />
      <button
        class="button secondary"
        :disabled="loading || adding"
      >
        {{ t('projects.go') }}
      </button>
    </form>
    <nav v-if="!adding">
      <button
        class="button compact"
        :disabled="loading"
        @click="browse('')"
      >
        <Icon
          name="FolderOpen"
          :size="14"
        />
        {{ t('projects.home') }}
      </button>
      <button
        v-if="current"
        class="button compact"
        :disabled="loading || current.directory === current.root"
        @click="browse(current.parent)"
      >
        <Icon
          name="ChevronUp"
          :size="14"
        />
        {{ t('projects.parent') }}
      </button>
      <button
        v-if="current"
        class="button compact"
        :disabled="loading || current.directory === current.root"
        @click="browse(current.root)"
      >
        {{ current.root }}
      </button>
      <button
        v-if="!keys && !files"
        ref="newButton"
        class="button secondary compact new-folder"
        :disabled="!ready"
        @click="startFolder"
      >
        <Icon
          name="Plus"
          :size="14"
        />
        {{ t('projects.newFolder') }}
      </button>
    </nav>
    <div v-else>
      <form
        class="new-folder-form"
        @submit.prevent="createFolder"
      >
        <input
          ref="nameInput"
          v-model="folderName"
          :placeholder="t('projects.folderName')"
          :aria-label="t('projects.folderName')"
          :disabled="saving"
          maxlength="255"
          autocomplete="off"
          required
          @input="folderError = ''"
        />
        <button
          class="button primary"
          :disabled="saving || !folderName.trim()"
        >
          {{ t('projects.createFolder') }}
        </button>
        <button
          type="button"
          class="icon-button"
          :aria-label="t('projects.cancelFolder')"
          :title="t('projects.cancelFolder')"
          :disabled="saving"
          @click="cancelFolder"
        >
          <Icon
            name="X"
            :size="15"
          />
        </button>
      </form>
      <p
        v-if="folderError"
        role="alert"
        class="error-message"
      >
        {{ messageText(folderError) }}
      </p>
    </div>
    <div
      class="directory-entries"
      :class="{ 'adding-folder': adding }"
      :key="current?.directory"
    >
      <div
        v-if="loading"
        class="schema-message"
        role="status"
      >
        {{ t('projects.loadingDirectory') }}
      </div>
      <div
        v-else-if="error"
        class="error-message"
        role="alert"
      >
        {{ messageText(error) }}
      </div>
      <div
        v-else-if="!folders.length && !current?.files?.length"
        class="schema-message"
      >
        {{
          t(
            files
              ? 'connection.noFiles'
              : keys
                ? 'projects.noKeys'
                : 'projects.noFolders',
          )
        }}
      </div>
      <template v-else>
        <button
          v-for="folder in folders"
          :key="folder.path"
          :disabled="adding"
          @click="browse(folder.path)"
        >
          <Icon
            name="FolderOpen"
            :size="16"
          />
          <span>{{ folder.name }}</span>
          <Icon
            name="ChevronRight"
            :size="14"
          />
        </button>
        <button
          v-for="file in current?.files"
          :key="file.path"
          :disabled="!ready"
          @click="emit('select', file.path)"
        >
          <Icon
            :name="keys ? 'KeyRound' : 'File'"
            :size="16"
          />
          <span>{{ file.name }}</span>
        </button>
      </template>
    </div>
    <footer class="modal-footer">
      <button
        class="button secondary"
        :disabled="saving"
        @click="emit('close')"
      >
        {{ t('common.cancel') }}
      </button>
      <button
        v-if="!keys && !files"
        ref="selectButton"
        class="button primary"
        :disabled="adding || !ready"
        @click="emit('select', current.directory)"
      >
        {{ t('projects.selectDirectory') }}
      </button>
    </footer>
  </dialog>
</template>

<style scoped>
.directory-picker {
  width: 580px;
}
.modal-heading,
.modal-heading h2 {
  margin: 0;
}
form,
nav {
  display: flex;
  gap: 6px;
  margin: 12px 0;
}
form input {
  flex: 1;
  font: 0.8125rem var(--mono);
}
nav,
footer {
  flex-wrap: wrap;
}
.new-folder {
  margin-left: auto;
}
.new-folder-form {
  align-items: center;
}
.new-folder-form + .error-message {
  margin: 0 0 12px;
}
.directory-entries {
  height: clamp(120px, 45dvh, 360px);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 6px;
  overflow: auto;
  padding: 5px;
}
.directory-entries.adding-folder {
  height: clamp(90px, 30dvh, 280px);
}
.directory-entries button {
  width: 100%;
  font-size: 0.875rem;
  text-align: left;
  padding: 9px;
  gap: 10px;
  border-radius: 4px;
}
.directory-entries span {
  flex: 1;
  overflow-wrap: anywhere;
}
.directory-entries :deep(svg) {
  color: var(--green);
}
.directory-entries button:hover:enabled,
nav button:hover:enabled {
  background: var(--theme-surface-223327, #223327);
}
@media (max-width: 680px) {
  .modal.directory-picker {
    padding: 16px;
  }
  .button {
    padding: 7px;
    font-size: 0.8125rem;
  }
}
</style>
