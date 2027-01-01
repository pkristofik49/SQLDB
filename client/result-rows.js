import { cellText } from './utils.js';

export function selectResultRows(
  rows,
  { search = '', sortIndex = -1, direction = 1, locale = 'cs', display } = {},
) {
  if (search) {
    const term = search.toLocaleLowerCase(locale);
    rows = rows.filter((row) =>
      row.some(
        (cell, index) =>
          cellText(cell).toLocaleLowerCase(locale).includes(term) ||
          display?.(cell, index).toLocaleLowerCase(locale).includes(term),
      ),
    );
  }
  if (sortIndex >= 0)
    rows = [...rows].sort((a, b) => {
      const av = a[sortIndex],
        bv = b[sortIndex];
      if (av === bv) return 0;
      if (av == null) return -direction;
      if (bv == null) return direction;
      return (
        direction *
        (typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : cellText(av).localeCompare(cellText(bv), locale, { numeric: true }))
      );
    });
  return rows;
}
