<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import ThemeSettings from './ThemeSettings.vue';
import ObjectTypeSettings from './ObjectTypeSettings.vue';
import {
  validQueryOption,
  queryDefaults,
  queryRange,
} from '../../shared/explorer-options';
import ParameterSettings from './ParameterSettings.vue';
import {
  themeStyles,
  syntaxLibrary,
  themeLibrary,
  paletteName,
} from '../appearance';
import GridSettings from './GridSettings.vue';
import DatabaseListSettings from './DatabaseListSettings.vue';
import DatabaseLabelSettings from './DatabaseLabelSettings.vue';
import ActivityBarSettings from './ActivityBarSettings.vue';
import ConnectionToolbarSettings from './ConnectionToolbarSettings.vue';
import DirectoryPicker from './DirectoryPicker.vue';
import { builtins } from '../../shared/themes';
import { t, locale, theme, messageText } from '../preferences';
import { useSettingsDraft } from '../settings-draft';
import { validDatabaseLabel } from '../../shared/database-label';
import { validGrid } from '../../shared/grid';
import Icon from './AppIcon.vue';
import DatabaseIcon from './DatabaseIcon.vue';
import { databaseNames } from '../connection-tree';

defineProps({ loadError: String, databases: Array });
const current = defineModel({ type: Object });
const { settings, appearance, browser, editLibrary, commit } =
  useSettingsDraft(current);
const emit = defineEmits(['close', 'retry', 'enginesChanged']);
function toggleEngine(type) {
  const disabled = new Set(settings.value.disabledEngines);
  if (disabled.has(type)) disabled.delete(type);
  else disabled.add(type);
  settings.value.disabledEngines = [...disabled];
}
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
  { title: 'bar.title', icon: 'PanelLeftOpen' },
  {
    title: 'labels.title',
    icon: 'ListTree',
    help: 'labels.help',
    options: [
      {
        key: 'clonePasswordsOnTargetChange',
        label: 'settings.clonePasswordsOnTargetChange',
        help: 'settings.clonePasswordsHelp',
      },
    ],
  },
  { title: 'settings.engines', icon: 'Database' },
  {
    title: 'categories.title',
    icon: 'Layers',
    list: 'categories',
    model: 'databaseCategories',
    help: 'categories.help',
  },
  {
    title: 'locations.title',
    icon: 'MapPin',
    list: 'locations',
    model: 'databaseLocations',
    help: 'locations.help',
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
  { title: 'grid.title', icon: 'Table2' },
  { title: 'settings.queries', icon: 'Clock3' },
  {
    title: 'settings.explorer',
    icon: 'Database',
    options: [
      {
        key: 'autoLoadObjects',
        label: 'settings.autoLoadObjects',
        help: 'settings.autoLoadHelp',
      },
      {
        key: 'separatePackages',
        label: 'settings.separatePackages',
        help: 'settings.packageHelp',
      },
    ],
  },
  { title: 'parameters.title', icon: 'List' },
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
const advanced = computed(() => section.value.title === 'parameters.title');
const display = computed(() => section.value.title === 'display.title');
const listEditor = ref(null);
function rangeMessage(key) {
  const { min, max } = queryRange(key);
  return t('settings.queryRange', {
    min,
    max: max.toLocaleString(locale.value),
  });
}
const libraryKey = computed(() => (syntax.value ? 'palettes' : 'themes'));
const valid = computed(() => {
  const draft = settings.value;
  if (!draft || !validDatabaseLabel(draft.databaseLabel)) return false;
  if (draft.grid && !validGrid(draft.grid)) return false;
  for (const key of Object.keys(queryDefaults))
    if (key in draft && !validQueryOption(key, draft[key])) return false;
  for (const [key, state] of Object.entries(appearance.value)) {
    const library = key === 'themes' ? themeLibrary : syntaxLibrary;
    for (const item of state.items) {
      if (item.name !== null && !item.name.trim()) return false;
      if (Object.entries(item.values).some(([k, v]) => !library.valid(k, v)))
        return false;
    }
  }
  return true;
});
function showLibrary(key) {
  if (!appearance.value[key]) editLibrary(key);
  syntax.value = key === 'palettes';
}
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
  if (!saving.value) emit('close');
}
async function select(item) {
  if (listEditor.value && !listEditor.value.finish()) return;
  syntax.value = false;
  if (item.title === 'display.title') showLibrary('themes');
  section.value = item;
  saveError.value = '';
  await nextTick();
  const selector = advanced.value ? '[type=search]' : '[role=switch]';
  dialog.value?.querySelector(selector)?.focus();
}
function openSection(title) {
  const palette = title === 'palette.title';
  const key = palette ? 'editor.title' : title;
  select(sections.find((item) => item.title === key));
  if (palette) showLibrary('palettes');
}
function chooseFolder(path) {
  picking.value = false;
  settings.value.worksheetDirectory = path;
}
async function save() {
  if (saving.value || !valid.value) return;
  if (listEditor.value && !listEditor.value.finish()) return;
  saving.value = true;
  saveError.value = '';
  try {
    const previous = current.value.disabledEngines.join();
    if (await commit()) {
      await nextTick();
      if (previous !== current.value.disabledEngines.join())
        emit('enginesChanged');
      emit('close');
    }
  } catch (e) {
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
    <div
      class="settings-body"
      :inert="saving"
    >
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
        :key="libraryKey"
        :syntax="syntax"
        :state="appearance[libraryKey]"
        :preview-theme="appearance.themes"
        :preview-palette="appearance.palettes"
        :saving="saving"
        @reload="editLibrary(libraryKey)"
      />
      <GridSettings
        v-else-if="grid && settings && !loadError"
        v-model="settings.grid"
        :saving="saving"
      />
      <ParameterSettings
        v-else-if="advanced && settings && !loadError"
        :settings="settings"
        :current="current"
        :appearance="appearance"
        :browser="browser"
        @section="openSection"
        @library="editLibrary"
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
          <template v-if="section.title === 'settings.engines'">
            <p>{{ t('settings.enginesHelp') }}</p>
            <div
              v-for="(label, type) in databaseNames"
              :key="type"
            >
              <label>
                <DatabaseIcon
                  :type="type"
                  aria-hidden="true"
                />
                <span class="engine-name">{{ label }}</span>
                <span class="switch">
                  <input
                    type="checkbox"
                    role="switch"
                    :disabled="saving"
                    :checked="!settings.disabledEngines.includes(type)"
                    @change="toggleEngine(type)"
                  />
                  <span></span>
                </span>
              </label>
            </div>
          </template>
          <ActivityBarSettings
            v-if="section.title === 'bar.title'"
            v-model="settings.activityBar"
            :saving="saving"
          />
          <template v-if="section.title === 'settings.queries'">
            <div
              v-for="key in Object.keys(queryDefaults)"
              :key="key"
            >
              <template v-if="key === 'outputRows'">
                <h4>Oracle DBMS_OUTPUT</h4>
                <p class="output-help">{{ t('settings.outputHelp') }}</p>
              </template>
              <label
                >{{ t(`settings.${key}`) }}
                <input
                  type="number"
                  v-model.number="settings[key]"
                  :min="queryRange(key).min"
                  :max="queryRange(key).max"
                  :aria-invalid="!validQueryOption(key, settings[key])"
                  :disabled="saving"
                />
              </label>
              <p
                v-if="!validQueryOption(key, settings[key])"
                role="alert"
              >
                {{ rangeMessage(key) }}
              </p>
              <p v-if="key === 'systemBatchSize'">
                {{ t('settings.batchHelp') }}
              </p>
              <p v-if="key === 'userTimeout'">
                {{ t('settings.timeoutHelp') }}
              </p>
              <p
                v-if="
                  key === 'outputBatch' && validQueryOption(key, settings[key])
                "
              >
                {{ rangeMessage(key) }}
              </p>
            </div>
          </template>
          <DatabaseLabelSettings
            v-if="section.title === 'labels.title'"
            v-model="settings.databaseLabel"
            :saving="saving"
          />
          <ConnectionToolbarSettings
            v-if="section.title === 'labels.title'"
            :order="settings.connectionToolbar"
            :saving="saving"
            @save="settings.connectionToolbar = $event"
          />
          <DatabaseListSettings
            v-if="section.list"
            :key="section.list"
            :list="section.list"
            :databases="databases"
            v-model="settings[section.model]"
            ref="listEditor"
            :saving="saving"
          />
          <button
            v-if="section.title === 'editor.title'"
            class="syntax-settings"
            :disabled="saving"
            @click="showLibrary('palettes')"
          >
            <Icon
              name="Palette"
              :size="17"
            />
            {{ t('settings.syntax') }}
            <span>{{
              paletteName(
                appearance.palettes?.items.find(
                  (i) => i.id === appearance.palettes.selected,
                ) ?? syntaxLibrary.active.value,
              )
            }}</span>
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
                  v-model="settings[option.key]"
                  :disabled="saving"
                  type="checkbox"
                  role="switch"
                  :aria-describedby="option.help"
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
          <ObjectTypeSettings
            v-if="
              section.title === 'settings.explorer' && settings.explorerTypes
            "
            v-model="settings.explorerTypes"
            :separate="settings.separatePackages"
            :saving="saving"
          />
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
        </template>
      </section>
    </div>
    <footer class="modal-footer">
      <p
        v-if="saveError"
        role="alert"
      >
        {{ messageText(saveError) }}
      </p>
      <p
        v-else-if="!valid && settings"
        role="status"
      >
        {{ t('settings.invalid') }}
      </p>
      <p
        v-else-if="section.help"
        role="status"
      >
        {{ t(section.help) }}
      </p>
      <button
        class="button secondary"
        :disabled="saving"
        @click="close"
      >
        {{ t('common.cancel') }}
      </button>
      <button
        class="button primary"
        :disabled="saving || !valid || !!loadError"
        @click="save"
      >
        <Icon
          :name="saving ? 'LoaderCircle' : 'Check'"
          :size="16"
        />
        {{ t(saving ? 'connection.saving' : 'settings.save') }}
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
  grid-template-rows: auto minmax(0, 1fr) auto;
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
input[type='number'] {
  width: 7rem;
  padding: 6px 9px;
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
h4 {
  margin: 0;
  font-size: 0.9375rem;
}
.output-help {
  margin-bottom: 14px;
}
.engine-name {
  flex: 1;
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
.modal-footer button {
  flex-shrink: 0;
}
.modal-footer p[role='alert'] {
  color: var(--theme-ink-ec9b98);
}
@media (max-width: 700px) {
  .modal-footer {
    flex-wrap: wrap;
  }
  .modal-footer p {
    width: 100%;
  }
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
