import { computed, ref, watch } from 'vue';
import { fontFace } from '../shared/font-styles';
import {
  builtins,
  themeMode,
  palettes,
  paletteLabels,
  syntaxFields,
  validSyntax,
  colorFields,
  defaultValue,
  validAttribute,
} from '../shared/themes';
import { t, theme, syntaxTheme } from './preferences';
import { api } from './api';
import { composite, readableColor } from './contrast';

function library(path, presets, cache, selected, base, name, valid) {
  const list = ref(presets);
  const error = ref('');
  const preview = ref(null);
  try {
    const previous = JSON.parse(localStorage.getItem(cache));
    if (
      Array.isArray(previous) &&
      previous.every(
        (item) =>
          typeof item.id === 'string' &&
          item.values &&
          presets.some((p) => p.base === item.base),
      )
    )
      list.value = [
        ...presets.map((p) => previous.find((i) => i.id === p.id) ?? p),
        ...previous.filter((i) => i.name !== null),
      ];
  } catch {}
  const active = computed(
    () =>
      list.value.find((item) => item.id === selected.value) ??
      list.value.find((item) => item.id === base.value) ??
      presets[0],
  );
  function apply(items, id) {
    list.value = items;
    selected.value = items.some((item) => item.id === id) ? id : base.value;
    error.value = '';
    try {
      localStorage.setItem(cache, JSON.stringify(items));
    } catch {}
  }
  async function load() {
    try {
      const data = await api(path);
      apply(data, selected.value);
    } catch (e) {
      error.value = e.message;
    }
  }
  return {
    path,
    presets,
    list,
    error,
    preview,
    active,
    selected,
    apply,
    load,
    name,
    valid,
  };
}

const choice = 'sqldb-theme-id';
export const selectedTheme = ref(theme.value);
try {
  selectedTheme.value = localStorage.getItem(choice) || theme.value;
} catch {}
export const themeName = (item) => item.name ?? t(`settings.${item.base}`);
export function themeSwatch({ base, values }) {
  const key = 'theme-accent-a4e7bd';
  const dark = themeMode(base) === 'dark';
  return {
    '--swatch-accent': validAttribute(key, values[key])
      ? values[key]
      : defaultValue(base, key),
    '--swatch-lightness': dark ? '30%' : '80%',
    '--swatch-symbol': dark ? '"☾"' : '"☀︎"',
    '--swatch-ink': dark ? '#fff' : '#17202a',
  };
}

export function themeOptionName(item) {
  const name = themeName(item);
  if (CSS.supports('appearance', 'base-select')) return name;
  const icon = item.base.endsWith('Blue')
    ? '🔵'
    : item.base.endsWith('Plum')
      ? '🟣'
      : '🟢';
  const mode = themeMode(item.base) === 'dark' ? '☾' : '☀︎';
  return icon + ' ' + mode + ' ' + name;
}
export const themeLibrary = library(
  '/themes',
  builtins,
  'sqldb-theme-cache',
  selectedTheme,
  theme,
  themeName,
  validAttribute,
);
export const { list: themes, active: activeTheme } = themeLibrary;
const appearance = computed(
  () => themeLibrary.preview.value ?? activeTheme.value,
);
export const paletteName = (item) => item.name ?? t(paletteLabels[item.base]);
export const syntaxLibrary = library(
  '/palettes',
  palettes,
  'sqldb-syntax-cache',
  syntaxTheme,
  theme,
  paletteName,
  validSyntax,
);
export const syntaxPalettes = syntaxLibrary.list;
export const loadThemes = () =>
  Promise.all([themeLibrary.load(), syntaxLibrary.load()]);

function applySyntax(styles, face) {
  const { base, values } =
    syntaxLibrary.preview.value ?? syntaxLibrary.active.value;
  const get = (key) =>
    validSyntax(key, values[key]) ? values[key] : defaultValue(base, key);
  const panel = styles['--theme-surface-151b1c'];
  const source = composite(styles['--sql-background'], panel);
  const editor = composite(styles['--sql-editor-background'], panel);
  for (const key of Object.keys(syntaxFields)) {
    const color = get(key);
    styles['--' + key] = readableColor(color, source);
    styles['--editor-' + key] = readableColor(color, editor);
    styles['--' + key + '-weight'] = get(key + '-bold') ? 700 : face.fontWeight;
    styles['--' + key + '-style'] = get(key + '-italic')
      ? 'italic'
      : face.fontStyle;
  }
  for (const key of ['--sql-gutter', '--sql-caret'])
    styles[key] = readableColor(styles[key], editor);
}

// Fix matching text/background colors without writing them back to SQLite.
const surfaces = {
  101416: ['dce1df', '7f8a8b'],
  '141a1d': ['88988f', '7f8a8b'],
  '18211b': ['d2dfd5'],
  '141b17': ['adbfaf', 'b9ceb9', '5d7967'],
  '1b2720': ['a8c1ae'],
};
function ensureContrast(styles) {
  for (const [surface, keys] of Object.entries(surfaces)) {
    const bg = styles['--theme-surface-' + surface];
    for (const ink of keys) {
      const key = '--theme-ink-' + ink;
      styles[key] = readableColor(styles[key], bg, 1.8);
    }
  }
  const button = '--theme-ink-142b1e';
  styles[button] = readableColor(
    styles[button],
    styles['--theme-accent-a4e7bd'],
    2,
  );
}

export function themeStyles(item) {
  const { base, values } = item;
  const styles = {
    '--sql-scheme': themeMode(base),
    ...fontFace(values.uiStyle),
  };
  // Keep the original label weights unless the whole UI is bold.
  styles['--ui-bold'] = styles.fontWeight === 700 ? 700 : 'initial';
  for (const key of Object.keys(colorFields)) {
    const value = values[key];
    styles['--' + key] = validAttribute(key, value)
      ? value
      : defaultValue(base, key);
  }
  ensureContrast(styles);
  applySyntax(styles, fontFace(values.codeStyle));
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
    theme.value = themeMode(item.base);
    try {
      localStorage.setItem(choice, item.id);
    } catch {}
  },
  { immediate: true },
);

watch(
  () => themeStyles(appearance.value),
  (next, previous = {}) => {
    const root = document.documentElement;
    root.dataset.theme = themeMode(appearance.value.base);
    root.toggleAttribute(
      'data-line-highlight',
      !next['--sql-current-line'].match(/^#\w{6}00$/),
    );
    root.dataset.syntax = syntaxTheme.value;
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
