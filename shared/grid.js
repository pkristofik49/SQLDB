import { fontFace, fontStyles } from './font-styles.js';

export const dateFormats = [
  'DD.MM.YYYY HH24:MI:SS',
  'DD.MM.YYYY',
  'YYYY-MM-DD HH24:MI:SS',
  'YYYY-MM-DD',
  'original',
];
const displayDefaults = {
  fontStyle: 'normal',
  dateFormat: dateFormats[0],
  showNull: true,
  showLob: true,
  lobLength: 100,
};
export const gridFields = {
  paddingX: { initial: 8, min: 0, max: 32 },
  paddingY: { initial: 5, min: 0, max: 24 },
  headerHeight: { initial: 32, min: 18, max: 72 },
  maxWidth: { initial: 430, min: 80, max: 3000 },
  fontSize: { initial: 12, min: 10, max: 24 },
  lineHeight: { initial: 1.6, min: 1, max: 2.5, step: 0.1 },
  lobLength: { initial: displayDefaults.lobLength, min: 1, max: 10000 },
};
export const gridFlags = {
  rows: true,
  columns: true,
  striped: true,
  numericRight: false,
  showNull: displayDefaults.showNull,
  showLob: displayDefaults.showLob,
};
export const defaultGrid = {
  ...displayDefaults,
  ...Object.fromEntries(
    Object.entries(gridFields).map(([key, { initial }]) => [key, initial]),
  ),
  ...gridFlags,
};

export function validGrid(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  // Retain layouts saved before the extra display options were available.
  const grid = { ...displayDefaults, ...value };
  if (Object.keys(grid).length !== Object.keys(defaultGrid).length)
    return false;
  return Object.keys(defaultGrid).every((key) => {
    const v = grid[key];
    if (key === 'fontStyle') return fontStyles.includes(v);
    if (key === 'dateFormat') return dateFormats.includes(v);
    if (Object.hasOwn(gridFlags, key)) return typeof v === 'boolean';
    const { min, max, step = 1 } = gridFields[key];
    return (
      Number.isFinite(v) &&
      v >= min &&
      v <= max &&
      Number.isInteger(v * (step === 1 ? 1 : 10))
    );
  });
}

export function gridStyles(grid) {
  if (!validGrid(grid)) return {};
  const face = fontFace(grid.fontStyle);
  return {
    '--grid-weight': face.fontWeight,
    '--grid-style': face.fontStyle,
    '--cell-x': grid.paddingX + 'px',
    '--cell-y': grid.paddingY + 'px',
    '--grid-height': grid.headerHeight + 'px',
    '--grid-max': grid.maxWidth + 'px',
    '--grid-font': grid.fontSize + 'px',
    '--grid-leading': grid.lineHeight,
    '--grid-row': grid.rows ? '1px' : '0px',
    '--grid-column': grid.columns ? '1px' : '0px',
    '--grid-stripe': grid.striped
      ? 'var(--theme-surface-172019)'
      : 'transparent',
    '--grid-number': grid.numericRight ? 'right' : 'left',
  };
}
