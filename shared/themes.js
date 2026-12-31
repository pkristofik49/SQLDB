import colors from './theme-colors.json' with { type: 'json' };
import { fontStyles } from './font-styles.js';

export const colorGroups = structuredClone(colors);
export const colorFields = Object.assign({}, ...Object.values(colorGroups));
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
function preset(base) {
  return { id: base, base, name: null, values: {} };
}

// The original green themes keep their IDs and the first two columns.
const themeIds = [
  'dark',
  'light',
  'darkBlue',
  'lightBlue',
  'darkPlum',
  'lightPlum',
];
export const builtins = themeIds.map(preset);
export const themeMode = (base) =>
  base.startsWith('light') ? 'light' : 'dark';

// Keep status, database and diff colors independent of the UI accent.
for (const [group, fields] of Object.entries(colorGroups)) {
  for (const [key, pair] of Object.entries(fields)) {
    const [dark, light] = pair;
    const fixed =
      ['differences', 'notices', 'states'].includes(group) ||
      /^(icon-|mark-|readonly-)/.test(key) ||
      [
        '#20332e',
        '#a9dfbf',
        '#3a5549',
        '#1d3043',
        '#92bdeb',
        '#354f66',
        '#95c7a2',
        '#7fa98a',
      ].includes(dark);
    if (key === 'theme-accent-a4e7bd') {
      pair.push('#85caff', '#165cb6', '#e3adff', '#84389a');
    } else if (fixed || isWarm(dark)) {
      pair.push(dark, light, dark, light);
    } else {
      for (const tint of [
        [-0.65, 0.1, 1],
        [0.55, -0.3, 0.9],
      ]) {
        pair.push(tinted(dark, tint), tinted(light, tint));
      }
    }
  }
}

function channels(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function isWarm(hex) {
  const [r, g, b] = channels(hex);
  return r > g + 4 || (r > b + 15 && g < r + 5);
}

// Preserve brightness and transparency, with stronger tint on active controls.
function tinted(hex, tint) {
  const rgb = channels(hex);
  const [r, g, b] = rgb;
  const level = 0.213 * r + 0.715 * g + 0.072 * b;
  const spread = Math.max(...rgb) - Math.min(...rgb);
  const strength = Math.min(255 - level, level, 4 + spread * 0.85);
  const result = tint.map((weight) =>
    Math.round(level + weight * strength)
      .toString(16)
      .padStart(2, '0'),
  );
  return '#' + result.join('') + hex.slice(7);
}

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
export const palettes = ['dark', 'light', 'navigator'].map(preset);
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
  return defaults[key] ?? colorFields[key][themeIds.indexOf(base)];
}

export function validAttribute(key, value) {
  if (Object.hasOwn(typography, key)) return typography[key].includes(value);
  return Object.hasOwn(colorFields, key) && isColor(value);
}
