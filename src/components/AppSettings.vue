<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import ThemeSettings from './ThemeSettings.vue';
import { themeStyles, syntaxLibrary, paletteName } from '../appearance';
import GridSettings from './GridSettings.vue';
import CategorySettings from './CategorySettings.vue';
import DirectoryPicker from './DirectoryPicker.vue';
import { builtins } from '../../shared/themes';
import { t, theme, messageText } from '../preferences';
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
  { title: 'display.title', icon: 'Palette' },
  { title: 'categories.title', icon: 'Layers' },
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
  { title: 'grid.title', icon: 'Table2' },
  {
    title: 'settings.explorer',
    icon: 'Database',
    options: [
      {
        key: 'separatePackages',
        label: 'settings.separatePackages',
        help: 'settings.packageHelp',
      },
    ],
  },
];
const dialog = ref(null);
const picking = ref(false);
const worksheetFolder = computed(
  () =>
    settings.value?.worksheetDirectory ||
    settings.value?.defaultWorksheetDirectory,
);
const section = ref(sections[0]);
const syntax = ref(false);
const grid = computed(() => section.value.title === 'grid.title');
const display = computed(() => section.value.title === 'display.title');
const editor = ref(null);
// Keep the controls legible even while previewing low-contrast colors.
const controls = computed(() => {
  if (!display.value && !syntax.value) return null;
  const base = builtins.find((item) => item.id === theme.value);
  const vars = themeStyles(base);
  return {
    ...vars,
    colorScheme: base.base,
    '--line': vars['--theme-border-293033'],
    '--green': vars['--theme-accent-a4e7bd'],
    '--muted': vars['--theme-ink-7f8a8b'],
    '--panel': vars['--theme-surface-151a1d'],
  };
});
const saving = ref(false);
const saveError = ref('');
onMounted(() => dialog.value.showModal());

function close() {
  if (!saving.value && (!editor.value || editor.value.canLeave()))
    emit('close');
}
async function select(item) {
  if (
    editor.value &&
    ((!syntax.value && item.title === section.value.title) ||
      !editor.value.canLeave())
  )
    return;
  syntax.value = false;
  section.value = item;
  saveError.value = '';
  await nextTick();
  dialog.value?.querySelector('[role=switch]')?.focus();
}
function chooseFolder(path) {
  picking.value = false;
  return save('worksheetDirectory', path);
}
async function save(key, value, input) {
  saving.value = true;
  saveError.value = '';
  try {
    settings.value = await api('/settings/' + key, {
      method: 'PUT',
      body: { value },
    });
  } catch (e) {
    if (input) input.checked = settings.value[key];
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
    :style="controls"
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
      <ThemeSettings
        v-if="display || syntax"
        :key="section.title"
        :syntax="syntax"
        ref="editor"
        v-model:saving="saving"
        @close="emit('close')"
      />
      <GridSettings
        v-else-if="grid && settings && !loadError"
        ref="editor"
        v-model="settings"
        v-model:saving="saving"
        @close="emit('close')"
      />
      <section v-else>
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
          <CategorySettings
            v-if="section.title === 'categories.title'"
            v-model="settings.databaseCategories"
            v-model:saving="saving"
          />
          <button
            v-if="section.title === 'editor.title'"
            class="syntax-settings"
            :disabled="saving"
            @click="syntax = true"
          >
            <Icon
              name="Palette"
              :size="17"
            />
            {{ t('settings.syntax') }}
            <span>{{ paletteName(syntaxLibrary.active.value) }}</span>
            <Icon
              name="ChevronRight"
              :size="15"
            />
          </button>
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
                  @change="
                    save(option.key, $event.target.checked, $event.target)
                  "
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
          <div
            v-if="section.title === 'editor.title'"
            class="worksheet-folder"
          >
            <div class="folder-controls">
              <label for="worksheet-directory">
                {{ t('settings.worksheetDirectory') }}
              </label>
              <button
                class="button secondary"
                :disabled="saving"
                @click="picking = true"
              >
                <Icon
                  name="FolderOpen"
                  :size="16"
                />
                {{ t('projects.pickDirectory') }}
              </button>
              <button
                class="button secondary"
                :disabled="saving || !settings.worksheetDirectory"
                :title="settings.defaultWorksheetDirectory"
                @click="chooseFolder('')"
              >
                {{ t('settings.resetDirectory') }}
              </button>
            </div>
            <input
              id="worksheet-directory"
              :value="worksheetFolder"
              :title="worksheetFolder"
              readonly
            />
            <p>{{ t('settings.worksheetDirectoryHelp') }}</p>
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
    <footer
      v-if="!display && !syntax && !(grid && settings && !loadError)"
      class="modal-footer"
    >
      <p
        v-if="settings && !saveError"
        role="status"
      >
        {{
          t(
            saving
              ? 'connection.saving'
              : section.title === 'categories.title'
                ? 'categories.help'
                : 'settings.autoSave',
          )
        }}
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
  <DirectoryPicker
    v-if="picking"
    :initial="worksheetFolder"
    @select="chooseFolder"
    @close="picking = false"
  />
</template>

<style scoped>
.modal.app-settings {
  width: 1040px;
  height: min(94dvh, 830px);
  max-height: 94dvh;
  padding: 0;
  overflow: hidden;
}
.app-settings[open] {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
}
.syntax-settings {
  display: flex;
  width: 100%;
  margin-bottom: 18px;
  color: var(--green);
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 6px;
  font-size: 0.875rem;
  padding: 10px;
  text-align: left;
}
.syntax-settings span {
  margin-left: auto;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 35%;
}
.folder-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.folder-controls label {
  margin-right: auto;
}
.worksheet-folder input {
  width: 100%;
  font-size: 0.875rem;
  height: 34px;
  padding: 6px 9px;
  text-overflow: ellipsis;
}
.settings-body {
  display: grid;
  grid-template-columns: minmax(140px, 21%) minmax(0, 1fr);
  min-height: 0;
  overflow: auto;
  align-content: start;
  grid-auto-rows: minmax(100%, auto);
}
@media (max-width: 700px) {
  .app-settings .settings-body {
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: auto;
  }
  .app-settings nav {
    display: grid;
    grid-template-columns: 1fr 1fr;
    padding: 4px;
    border-bottom: 1px solid var(--line);
  }
  .app-settings nav button {
    justify-content: center;
    font-size: 0.75rem;
  }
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
