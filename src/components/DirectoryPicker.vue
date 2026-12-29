<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { t, locale, messageText } from '../preferences';
import { api } from '../api';
import Icon from './AppIcon.vue';

const props = defineProps({ initial: String });
const emit = defineEmits(['select', 'close']);
const dialog = ref(null);
const path = ref(props.initial || '');
const current = ref(null);
const loading = ref(false);
const error = ref('');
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
async function browse(target) {
  if (loading.value) return;
  const controller = new AbortController();
  request = controller;
  const timer = setTimeout(() => controller.abort(), 10000);
  loading.value = true;
  path.value = target;
  error.value = '';
  try {
    const result = await api('/projects/directories', {
      method: 'POST',
      body: { path: target },
      signal: controller.signal,
    });
    current.value = result;
    path.value = result.directory;
  } catch (cause) {
    error.value = controller.signal.aborted
      ? t('projects.directoryTimeout')
      : cause.message;
  } finally {
    clearTimeout(timer);
    loading.value = false;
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
    @cancel.prevent="emit('close')"
  >
    <header class="modal-heading">
      <h2 id="directory-title">{{ t('projects.pickDirectory') }}</h2>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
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
        :readonly="loading"
        spellcheck="false"
        maxlength="4096"
      />
      <button
        class="button secondary"
        :disabled="loading"
      >
        {{ t('projects.go') }}
      </button>
    </form>
    <nav>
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
    </nav>
    <div
      class="directory-entries"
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
        v-else-if="!folders.length"
        class="schema-message"
      >
        {{ t('projects.noFolders') }}
      </div>
      <template v-else>
        <button
          v-for="folder in folders"
          :key="folder.path"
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
      </template>
    </div>
    <footer class="modal-footer">
      <button
        class="button secondary"
        @click="emit('close')"
      >
        {{ t('common.cancel') }}
      </button>
      <button
        class="button primary"
        :disabled="loading || !!error || path !== current?.directory"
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
.directory-entries {
  height: clamp(120px, 45dvh, 360px);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 6px;
  overflow: auto;
  padding: 5px;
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
.directory-entries button:hover,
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
