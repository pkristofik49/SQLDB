import colors from './theme-colors.json' with { type: 'json' };
import { fontStyles } from './font-styles.js';

export const colorGroups = colors;
export const colorFields = Object.assign({}, ...Object.values(colors));
export const fonts = {
  uiFont: ['DM Sans', 'Segoe UI', 'Arial', 'Verdana', 'Tahoma', 'system-ui'],
  codeFont: ['IBM Plex Mono', 'Consolas', 'Courier New', 'monospace'],
};
export const sizes = {
  uiSize: [12, 13, 14, 15, 16, 17, 18, 19, 20],
  codeSize: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24],
  lineHeight: [1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2],
};
export const typography = {
  ...fonts,
  uiStyle: fontStyles,
  codeStyle: fontStyles,
  ...sizes,
};
export const defaults = {
  uiFont: fonts.uiFont[0],
  uiStyle: 'normal',
  codeFont: fonts.codeFont[0],
  codeStyle: 'normal',
  uiSize: 16,
  codeSize: 14,
  lineHeight: 1.5,
};
export const builtins = ['dark', 'light'].map((base) => ({
  id: base,
  base,
  name: null,
  values: {},
}));

// Each column is one preset. Backgrounds belong to the interface theme.
export const syntaxFields = {
  'sql-text': ['#e3eaf2', '#222b38', '#000000'],
  'sql-keyword': ['#cb9cff', '#183fc4', '#0000ff'],
  'sql-function': ['#ffd166', '#984100', '#000000'],
  'sql-type': ['#46e1d0', '#006d65', '#a000a0'],
  'sql-string': ['#ace582', '#a51f49', '#008080'],
  'sql-number': ['#ff9a80', '#7728ac', '#000080'],
  'sql-comment': ['#91a69f', '#52695e', '#008000'],
  'sql-operator': ['#e3eaf2', '#222b38', '#ff0000'],
};
export const palettes = [
  ...builtins,
  { id: 'navigator', base: 'navigator', name: null, values: {} },
];
export const paletteLabels = {
  dark: 'settings.syntaxDark',
  light: 'settings.syntaxLight',
  navigator: 'settings.syntaxNavigator',
};
export function validSyntax(key, value) {
  if (Object.hasOwn(syntaxFields, key)) return isColor(value);
  const field = key.replace(/-(bold|italic)$/, '');
  return (
    field !== key &&
    Object.hasOwn(syntaxFields, field) &&
    typeof value === 'boolean'
  );
}

function isColor(value) {
  return (
    typeof value === 'string' && /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(value)
  );
}

export function defaultValue(base, key) {
  if (Object.hasOwn(syntaxFields, key))
    return syntaxFields[key][palettes.findIndex((p) => p.id === base)];
  if (key.endsWith('-bold'))
    return (
      key === 'sql-keyword-bold' ||
      (base === 'navigator' &&
        ['sql-type-bold', 'sql-operator-bold'].includes(key))
    );
  if (key.endsWith('-italic'))
    return base !== 'navigator' && key === 'sql-comment-italic';
  return defaults[key] ?? colorFields[key][base === 'light' ? 1 : 0];
}

export function validAttribute(key, value) {
  if (Object.hasOwn(typography, key)) return typography[key].includes(value);
  return Object.hasOwn(colorFields, key) && isColor(value);
}
