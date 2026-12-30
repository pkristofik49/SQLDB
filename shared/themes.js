import colors from './theme-colors.json' with { type: 'json' };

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
export const typography = { ...fonts, ...sizes };
export const defaults = {
  uiFont: fonts.uiFont[0],
  codeFont: fonts.codeFont[0],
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

export function defaultValue(base, key) {
  return defaults[key] ?? colorFields[key][base === 'light' ? 1 : 0];
}

export function validAttribute(key, value) {
  if (Object.hasOwn(typography, key)) return typography[key].includes(value);
  return (
    Object.hasOwn(colorFields, key) &&
    typeof value === 'string' &&
    /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(value)
  );
}
