import { string } from '../export-values.js';
export const normalize = (name) => name.toUpperCase();
export const blob = (hex) => 'X' + string(hex);
export const textValue = string;
export function merge({ into, keyIndexes, ids, rest }) {
  const conflict = keyIndexes.map((i) => ids[i]).join(', ');
  const update = rest.map((i) => ids[i] + ' = excluded.' + ids[i]);
  return (
    into +
    '\nON CONFLICT (' +
    conflict +
    ') DO ' +
    (update.length ? 'UPDATE SET ' + update.join(', ') : 'NOTHING') +
    ';'
  );
}
