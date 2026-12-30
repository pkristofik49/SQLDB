import { computed, ref, watch } from 'vue';
import {
  builtins,
  colorFields,
  defaultValue,
  validAttribute,
} from '../shared/themes';
import { t, theme, syntaxTheme } from './preferences';
import { api } from './api';

const choice = 'sqldb-theme-id';
const cache = 'sqldb-theme-cache';
const items = ref(builtins);
export const selectedTheme = ref(theme.value);
export const themeError = ref('');
export const preview = ref(null);

try {
  const saved = JSON.parse(localStorage.getItem(cache));
  if (
    Array.isArray(saved) &&
    saved.length >= 2 &&
    saved.every(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        ['light', 'dark'].includes(item.base) &&
        item.values,
    )
  ) {
    items.value = saved;
  }
  selectedTheme.value = localStorage.getItem(choice) || theme.value;
} catch {}

export const themeName = (item) => item.name ?? t(`settings.${item.base}`);
export const themes = computed(() => items.value);
export const activeTheme = computed(
  () =>
    items.value.find((item) => item.id === selectedTheme.value) ??
    items.value.find((item) => item.id === theme.value) ??
    builtins[0],
);

export function applyThemes(list, id) {
  items.value = list;
  selectedTheme.value = list.some((item) => item.id === id) ? id : theme.value;
  themeError.value = '';
  try {
    localStorage.setItem(cache, JSON.stringify(list));
  } catch {}
}

export async function loadThemes() {
  try {
    const list = await api('/themes');
    applyThemes(list, selectedTheme.value);
  } catch (e) {
    themeError.value = e.message;
  }
}

export function themeStyles(item, syntax = 'auto') {
  const { base, values } = item;
  const styles = {};
  for (const key of Object.keys(colorFields)) {
    if (key.startsWith('sql-') && syntax !== 'auto') continue;
    const value = values[key];
    styles['--' + key] = validAttribute(key, value)
      ? value
      : defaultValue(base, key);
  }
  if (validAttribute('uiFont', values.uiFont))
    styles.fontFamily = values.uiFont + ', system-ui, sans-serif';
  if (validAttribute('codeFont', values.codeFont))
    styles['--mono'] = values.codeFont + ', monospace';
  if (validAttribute('uiSize', values.uiSize))
    styles.fontSize = values.uiSize + 'px';
  if (validAttribute('codeSize', values.codeSize))
    styles['--sql-font-size'] = values.codeSize + 'px';
  if (validAttribute('lineHeight', values.lineHeight))
    styles['--sql-leading'] = values.lineHeight;
  return styles;
}

watch(
  activeTheme,
  (item) => {
    theme.value = item.base;
    try {
      localStorage.setItem(choice, item.id);
    } catch {}
  },
  { immediate: true },
);

const appearance = computed(() => preview.value ?? activeTheme.value);
watch(
  () => themeStyles(appearance.value, syntaxTheme.value),
  (next, previous = {}) => {
    const root = document.documentElement;
    root.dataset.theme = appearance.value.base;
    root.dataset.syntax =
      syntaxTheme.value === 'auto' ? appearance.value.base : syntaxTheme.value;
    const assign = (key, value) => {
      if (key.startsWith('--')) root.style.setProperty(key, value);
      else root.style[key] = value;
    };
    for (const key of Object.keys(previous))
      if (!(key in next)) assign(key, '');
    for (const [key, value] of Object.entries(next))
      if (value !== previous[key]) assign(key, value);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', next['--theme-surface-101416']);
  },
  { immediate: true },
);
