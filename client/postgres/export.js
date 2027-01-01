import { dateParts } from '../result-cell.js';
import { string } from '../export-values.js';
export const mergeSource = '(VALUES (1)) s(n)';
export function blob(hex) {
  return 'decode(' + string(hex) + ", 'hex')";
}
export function textValue(text, type) {
  if (['1082', '1114'].includes(type)) {
    // pg represents a local date or timestamp as a JS Date on the wire.
    const parts = dateParts(text);
    if (parts) {
      const [y, m, d, time] = parts;
      const day = [y, m, d].join('-');
      if (type === '1082') return 'DATE ' + string(day);
      const fraction = text.match(/\.\d+/)?.[0] ?? '';
      return 'TIMESTAMP ' + string(day + ' ' + time + fraction);
    }
  }
  if (text.includes('\\')) return 'E' + string(text.replaceAll('\\', '\\\\'));
  return string(text);
}
