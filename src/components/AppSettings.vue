<script setup>
import { nextTick, onMounted, ref } from 'vue';
import { t, messageText } from '../preferences';
import { api } from '../api';
import Icon from './AppIcon.vue';

defineProps({ loadError: String });
const settings = defineModel({ type: Object });
const emit = defineEmits(['close', 'retry']);
const sections = [
  {
    title: 'settings.general',
    icon: 'Settings2',
    options: [
      {
        key: 'example',
        label: 'settings.example',
        help: 'settings.exampleHelp',
      },
    ],
  },
  {
    title: 'editor.title',
    icon: 'FileCode2',
    options: [
      { key: 'showLineNumbers', label: 'settings.showLineNumbers' },
      {
        key: 'autoConnectOnRun',
        label: 'settings.autoConnectOnRun',
        help: 'settings.autoConnectHelp',
      },
    ],
  },
];
const dialog = ref(null);
const section = ref(sections[0]);
const saving = ref(false);
const saveError = ref('');
onMounted(() => dialog.value.showModal());

function close() {
  if (!saving.value) emit('close');
}
async function select(item) {
  section.value = item;
  saveError.value = '';
  await nextTick();
  dialog.value?.querySelector('[role=switch]')?.focus();
}
async function save(key, input) {
  const value = input.checked;
  saving.value = true;
  saveError.value = '';
  try {
    settings.value = await api('/settings/' + key, {
      method: 'PUT',
      body: { value },
    });
  } catch (e) {
    input.checked = settings.value[key];
    saveError.value = e.message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="modal app-settings"
    aria-labelledby="app-settings-title"
    @cancel.prevent="close"
    @click.self="close"
  >
    <header class="modal-heading">
      <Icon
        name="Settings"
        :size="21"
      />
      <h2 id="app-settings-title">{{ t('nav.settings') }}</h2>
      <button
        class="icon-button"
        :aria-label="t('common.close')"
        :disabled="saving"
        @click="close"
      >
        <Icon
          name="X"
          :size="18"
        />
      </button>
    </header>
    <div class="settings-body">
      <nav :aria-label="t('nav.settings')">
        <button
          v-for="item in sections"
          :key="item.title"
          :aria-current="item.title === section.title"
          :disabled="saving"
          @click="select(item)"
        >
          <Icon
            :name="item.icon"
            :size="16"
          />
          {{ t(item.title) }}
        </button>
      </nav>
      <section>
        <h3>{{ t(section.title) }}</h3>
        <template v-if="loadError">
          <p role="alert">{{ messageText(loadError) }}</p>
          <button
            class="button secondary"
            @click="emit('retry')"
          >
            {{ t('common.retry') }}
          </button>
        </template>
        <p
          v-else-if="!settings"
          role="status"
        >
          {{ t('activity.loading') }}
        </p>
        <template v-else>
          <div
            v-for="option in section.options"
            :key="option.key"
          >
            <label>
              {{ t(option.label) }}
              <span class="switch">
                <input
                  :checked="settings[option.key]"
                  :disabled="saving"
                  type="checkbox"
                  role="switch"
                  :aria-describedby="option.help"
                  @change="save(option.key, $event.target)"
                />
                <span></span>
              </span>
            </label>
            <p
              v-if="option.help"
              :id="option.help"
            >
              {{ t(option.help) }}
            </p>
          </div>
          <p
            v-if="saveError"
            role="alert"
          >
            {{ messageText(saveError) }}
          </p>
        </template>
      </section>
    </div>
    <footer class="modal-footer">
      <p
        v-if="settings && !saveError"
        role="status"
      >
        {{ t(saving ? 'connection.saving' : 'settings.autoSave') }}
      </p>
      <button
        class="button secondary"
        :disabled="saving"
        @click="close"
      >
        {{ t('common.close') }}
      </button>
    </footer>
  </dialog>
</template>

<style scoped>
.app-settings {
  width: 760px;
  padding: 0;
}
.modal-heading {
  gap: 10px;
  padding: 16px 20px;
  margin: 0;
  border-bottom: 1px solid var(--line);
}
.modal-heading h2 {
  flex: 1;
  font-size: 1.25rem;
  margin: 0;
}
.settings-body {
  display: grid;
  grid-template-columns: minmax(100px, 28%) 1fr;
  min-height: min(320px, 50dvh);
}
nav {
  background: var(--panel);
  border-right: 1px solid var(--line);
  padding: 12px 8px;
}
nav button {
  width: 100%;
  justify-content: flex-start;
  border-radius: 6px;
  padding: 10px 8px;
  gap: 8px;
  font-size: 0.875rem;
  color: var(--muted);
}
nav button:hover,
nav button[aria-current='true'] {
  color: var(--green);
  background: color-mix(in srgb, var(--green) 12%, transparent);
}
section {
  padding: clamp(12px, 3vw, 26px);
}
h3 {
  font-size: 1.0625rem;
  margin: 0 0 20px;
}
section > div + div {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}
label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.875rem;
  gap: 10px;
  cursor: pointer;
}
p {
  color: var(--muted);
  font-size: 0.8125rem;
  margin-top: 6px;
  line-height: 1.5;
}
p[role='alert'] {
  color: var(--theme-ink-ec9b98, #ec9b98);
  margin: 12px 0;
}
.modal-footer p {
  margin: 0 auto 0 0;
}
.modal-footer {
  align-items: center;
  margin: 0;
  padding: 12px 20px;
}
@media (max-width: 500px) {
  nav button svg {
    display: none;
  }
}
</style>
