import { defaultGrid } from '../shared/grid.js';
import { cellText, isBlob } from './utils.js';

export function isLob(value, column) {
  return (
    value != null &&
    (isBlob(value) || /^(?:N?CLOB|BLOB|BYTEA|17)$/i.test(column.type))
  );
}

export function dateParts(value) {
  if (typeof value !== 'string') return;
  const match = value.match(
    /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d:\d\d(?::\d\d)?)(?:\.\d+)?(Z)?)?$/,
  );
  if (!match) return;
  if (match[5]) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return;
    const two = (n) => String(n).padStart(2, '0');
    return [
      String(date.getFullYear()).padStart(4, '0'),
      two(date.getMonth() + 1),
      two(date.getDate()),
      date.toTimeString().slice(0, 8),
    ];
  }
  return match.slice(1, 5);
}

export function displayCell(value, column, grid = {}) {
  if (value == null) return grid.showNull === false ? '' : 'NULL';
  if (isLob(value, column)) {
    if (grid.showLob === false) return '...';
    const limit = grid.lobLength ?? defaultGrid.lobLength;
    const text = cellText(value);
    if (text.length <= limit) return text;
    const prefix = Array.from(text.slice(0, limit * 2 + 1)).slice(0, limit);
    const start = prefix.join('');
    return start.length < text.length ? start + '…' : start;
  }
  const format = grid.dateFormat ?? defaultGrid.dateFormat;
  if (/^(date|1082)$/i.test(column.type) && format !== 'original') {
    const parts = dateParts(value);
    if (parts) {
      const [y, m, d, time] = parts;
      const date = format.startsWith('DD')
        ? [d, m, y].join('.')
        : [y, m, d].join('-');
      return time && format.includes('HH24') && column.type !== '1082'
        ? date + ' ' + time
        : date;
    }
  }
  return cellText(value);
}
