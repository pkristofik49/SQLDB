import { tokenize } from '../sql-statements.js';

// DBMS_METADATA can still emit LOB storage with SEGMENT_ATTRIBUTES off.
// Work on the comparison copy before formatting or aligning the two sides.
export function omitTableStorage(text) {
  if (!/\b(?:LOB|STORAGE|TABLESPACE)\b/i.test(text)) return text;
  const tokens = tokenize(text, 'oracle');
  const word = (i) => tokens[i]?.word;
  const quoted = (i) => text[tokens[i]?.start] === '"';
  if (word(0) !== 'CREATE') return text;

  // Return the position after a balanced group, including nested STORAGE.
  function afterGroup(i) {
    if (word(i) !== '(') return null;
    let depth = 1;
    while (++i < tokens.length && word(i) !== ';') {
      if (word(i) === '(') depth++;
      if (word(i) === ')' && --depth === 0) return i + 1;
    }
    return null;
  }

  function afterLob(i) {
    const store = afterGroup(i + 1);
    if (store == null || word(store) !== 'STORE' || word(store + 1) !== 'AS')
      return null;
    let j = store + 2;
    if (['SECUREFILE', 'BASICFILE'].includes(word(j))) j++;
    if (
      quoted(j) ||
      (tokens[j]?.kind === 'word' &&
        (word(j + 1) === '(' || /^SYS_LOB/.test(word(j))) &&
        !['LOB', 'STORAGE', 'INMEMORY'].includes(word(j)))
    )
      j++;
    if (word(j) === '(') return afterGroup(j);
    return j > store + 2 ? j : null;
  }

  let i = 1;
  while (['GLOBAL', 'PRIVATE', 'TEMPORARY'].includes(word(i))) i++;
  if (word(i++) !== 'TABLE') return text;
  while (i < tokens.length && word(i) !== '(') {
    if (['AS', 'SELECT', ';'].includes(word(i))) return text;
    i++;
  }
  i = afterGroup(i);
  if (i == null) return text;

  let start = 0;
  let result = '';
  while (i < tokens.length && ![';', 'AS', 'SELECT'].includes(word(i))) {
    // Skip other groups intact, e.g. partition bounds and check expressions.
    if (word(i) === '(') {
      i = afterGroup(i);
      if (i == null) return text;
      continue;
    }
    let next;
    if (word(i) === 'LOB') next = afterLob(i);
    else if (word(i) === 'STORAGE') next = afterGroup(i + 1);
    else if (
      word(i) === 'TABLESPACE' &&
      (quoted(i + 1) || tokens[i + 1]?.kind === 'word')
    )
      next = i + 2;
    else {
      i++;
      continue;
    }
    if (next == null) return text;
    const previous = tokens[i - 1].end;
    const gap = text.slice(previous, tokens[i].start);
    result += text.slice(start, gap.trim() ? tokens[i].start : previous);
    start = tokens[next - 1].end;
    i = next;
  }
  return result + text.slice(start);
}
