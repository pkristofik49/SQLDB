<script setup>
import { confirmAction } from '../dialog';
import { computed, nextTick, ref, watch } from 'vue';
import { t, messageText } from '../preferences';
import {
  themeLibrary,
  syntaxLibrary,
  activeTheme,
  themeSwatch,
  themeOptionName,
} from '../appearance';
import {
  colorGroups,
  defaultValue,
  typography,
  syntaxFields,
} from '../../shared/themes';
import Icon from './AppIcon.vue';
import { draftId } from '../settings-draft';
import ThemeSample from './ThemeSample.vue';
import FontStyleSelect from './FontStyleSelect.vue';

const props = defineProps({
  syntax: Boolean,
  state: Object,
  saving: Boolean,
  previewTheme: Object,
  previewPalette: Object,
});
const emit = defineEmits(['reload']);
const themes = computed(() => props.state.items);
const activeItem = (state) => state?.items.find((i) => i.id === state.selected);
const draft = computed(() => activeItem(props.state));
const library = props.syntax ? syntaxLibrary : themeLibrary;
const {
  name: themeName,
  load: loadThemes,
  error: themeError,
  valid: validAttribute,
} = library;
const label = (key, params = {}) =>
  t(`${props.syntax ? 'palette' : 'display'}.${key}`, params);
const group = ref('general');
const filter = ref('');
const nameInput = ref(null);
const fields = ref(null);
const groups = {
  general: colorGroups.general,
  typography,
  sql: colorGroups.sql,
  ...colorGroups,
};
const title = (key) => t(`display.${key}`);
const custom = computed(() => draft.value.name !== null);
const invalid = computed(() =>
  Object.entries(draft.value.values).find(
    ([key, value]) => !validAttribute(key, value),
  ),
);
const shown = computed(() => {
  if (props.syntax) return Object.keys(syntaxFields);
  const text = filter.value.trim().toLocaleLowerCase();
  if (!text) return Object.keys(groups[group.value]);
  return Object.values(groups)
    .flatMap((g) => Object.keys(g))
    .filter((key) =>
      [title(key), key, String(value(key))].some((item) =>
        item.toLocaleLowerCase().includes(text),
      ),
    );
});
watch([group, filter], () => fields.value?.scrollTo(0, 0));
async function duplicate() {
  const name = t('display.copy', { name: themeName(draft.value) }).slice(0, 60);
  const item = {
    ...draft.value,
    name,
    id: draftId(),
    values: { ...draft.value.values },
  };
  themes.value.push(item);
  props.state.selected = item.id;
  await nextTick();
  nameInput.value?.select();
}
function value(key) {
  if (key === 'codeSize' && matchMedia('(max-width: 900px)').matches)
    return draft.value.values.codeSize ?? 13;
  return draft.value.values[key] ?? defaultValue(draft.value.base, key);
}
function set(key, v) {
  if (
    key !== 'codeSize' &&
    key !== 'lineHeight' &&
    v === defaultValue(draft.value.base, key)
  )
    delete draft.value.values[key];
  else draft.value.values[key] = v;
}
function color(key) {
  const v = value(key);
  return validAttribute(key, v) ? v : defaultValue(draft.value.base, key);
}
function setPicker(key, rgb) {
  const alpha = color(key).slice(7);
  set(key, rgb + (alpha === '00' ? '' : alpha));
}
function resetField(key) {
  delete draft.value.values[key];
  if (props.syntax) {
    delete draft.value.values[key + '-bold'];
    delete draft.value.values[key + '-italic'];
  }
}
function hex(key, raw) {
  let text = raw.trim().toLowerCase();
  if (!text.startsWith('#')) text = '#' + text;
  set(key, text);
}
async function retry() {
  await loadThemes();
  if (!themeError.value) emit('reload');
}
async function remove() {
  const item = draft.value;
  if (!(await confirmAction(label('remove', { name: item.name })))) return;
  props.state.selected = item.base;
  props.state.items = themes.value.filter((i) => i.id !== item.id);
}
</script>

<template>
  <div class="theme-settings">
    <h3>{{ label('title') }}</h3>
    <template v-if="themeError">
      <p role="alert">{{ messageText(themeError) }}</p>
      <button
        class="button secondary"
        @click="retry"
      >
        {{ t('common.retry') }}
      </button>
    </template>
    <template v-else>
      <fieldset :disabled="saving">
        <div class="theme-line">
          <select
            :value="draft.id"
            :class="{ 'theme-menu': !syntax }"
            :style="syntax ? null : themeSwatch(draft)"
            :aria-label="label('edit')"
            @change="state.selected = $event.target.value"
          >
            <option
              v-for="item in themes"
              :key="item.id"
              :value="item.id"
              :style="syntax ? null : themeSwatch(item)"
            >
              {{ syntax ? themeName(item) : themeOptionName(item) }}
            </option>
          </select>
          <button
            class="button secondary compact"
            :disabled="!draft.id || !!invalid"
            @click="duplicate"
          >
            <Icon
              name="Plus"
              :size="16"
            />{{ t('display.new') }}
          </button>
          <button
            v-if="custom && draft.id"
            class="icon-button danger-hover"
            :title="label('delete')"
            :aria-label="label('delete')"
            @click="remove"
          >
            <Icon
              name="Trash2"
              :size="16"
            />
          </button>
        </div>
        <div
          v-if="custom"
          class="variant"
        >
          <label
            >{{ label('name') }}
            <input
              ref="nameInput"
              v-model="draft.name"
              maxlength="60"
              required
            />
          </label>
          <label
            >{{ label('base') }}
            <select
              v-model="draft.base"
              :class="{ 'theme-menu': !syntax }"
              :style="
                syntax ? null : themeSwatch({ base: draft.base, values: {} })
              "
            >
              <option
                v-for="base in library.presets"
                :key="base.id"
                :value="base.id"
                :style="syntax ? null : themeSwatch(base)"
              >
                {{ syntax ? themeName(base) : themeOptionName(base) }}
              </option>
            </select>
          </label>
        </div>
        <ThemeSample
          :draft="activeItem(previewTheme) ?? activeTheme"
          :palette="activeItem(previewPalette)"
        />
        <p v-if="syntax">{{ t('palette.contrast') }}</p>
        <div
          v-else
          class="theme-line filters"
        >
          <select
            v-model="group"
            :aria-label="t('display.group')"
            @change="filter = ''"
          >
            <option
              v-for="(_, key) in groups"
              :key="key"
              :value="key"
            >
              {{ title(key) }}
            </option>
          </select>
          <label class="search">
            <Icon
              name="Search"
              :size="15"
            />
            <input
              v-model="filter"
              type="search"
              :placeholder="t('display.search')"
              :aria-label="t('display.search')"
            />
          </label>
        </div>
        <div
          ref="fields"
          class="theme-fields"
          :class="{ 'palette-fields': syntax }"
        >
          <p v-if="!shown.length">{{ t('display.noMatch') }}</p>
          <div
            v-for="key in shown"
            :key="key"
            class="theme-field"
            :data-field="key"
          >
            <label
              :for="'field-' + key"
              :title="title(key)"
              >{{ title(key) }}</label
            >
            <FontStyleSelect
              v-if="key === 'uiStyle' || key === 'codeStyle'"
              :id="'field-' + key"
              :model-value="value(key)"
              @update:model-value="set(key, $event)"
            />
            <select
              v-else-if="typography[key]"
              :id="'field-' + key"
              :value="value(key)"
              @change="set(key, typography[key][$event.target.selectedIndex])"
            >
              <option
                v-for="v in typography[key]"
                :key="v"
                :value="v"
              >
                {{ v }}{{ key.endsWith('Size') ? ' px' : '' }}
              </option>
            </select>
            <div
              v-if="syntax"
              class="font-options"
            >
              <button
                v-for="attr in ['bold', 'italic']"
                :key="attr"
                :aria-pressed="value(key + '-' + attr)"
                :aria-label="title(key) + ' · ' + label(attr)"
                :title="label(attr)"
                @click="set(key + '-' + attr, !value(key + '-' + attr))"
              >
                <b v-if="attr === 'bold'">B</b><i v-else>I</i>
              </button>
            </div>
            <div
              v-if="!typography[key]"
              class="color-pair"
            >
              <input
                type="color"
                :value="color(key).slice(0, 7)"
                :aria-label="t('display.color', { label: title(key) })"
                @input="setPicker(key, $event.target.value)"
              />
              <input
                :id="'field-' + key"
                class="hex"
                :aria-invalid="!validAttribute(key, value(key))"
                spellcheck="false"
                :title="t('display.hex')"
                maxlength="9"
                :value="value(key)"
                @input="hex(key, $event.target.value)"
              />
            </div>
            <button
              class="icon-button"
              :disabled="
                ![key, key + '-bold', key + '-italic'].some(
                  (k) => k in draft.values,
                )
              "
              :aria-label="t('display.undo', { label: title(key) })"
              :title="t('display.reset')"
              @click="resetField(key)"
            >
              <Icon
                name="Undo2"
                :size="14"
              />
            </button>
          </div>
        </div>
      </fieldset>
      <p
        v-if="invalid"
        role="alert"
      >
        {{ title(invalid[0]) }} · {{ t('display.invalid') }}
      </p>
      <footer>
        <button
          class="button compact subtle"
          :disabled="saving || !Object.keys(draft.values).length"
          @click="draft.values = {}"
        >
          <Icon
            name="Undo2"
            :size="15"
          />{{ t('display.reset') }}
        </button>
      </footer>
    </template>
  </div>
</template>
<style scoped src="./theme-settings.css"></style>
