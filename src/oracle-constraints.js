import { tokenize } from './sql-statements.js';

// Match only out-of-line constraints. Inline checks belong to their column.
function constraintAt(tokens, index) {
  const word = (i) => tokens[i]?.word;
  if (word(index) === 'CONSTRAINT') index += 2;
  switch (word(index)) {
    case 'PRIMARY':
    case 'FOREIGN':
      return word(index + 1) === 'KEY' && word(index + 2) === '(';
    case 'UNIQUE':
    case 'CHECK':
      return word(index + 1) === '(';
    default:
      return false;
  }
}

// Move complete clauses between constraint slots, leaving the commas,
// column definitions and everything after the table body in place.
export function sortTableConstraints(text, keyFor) {
  if (!/\b(?:PRIMARY|FOREIGN|UNIQUE|CHECK)\b/i.test(text)) return text;
  const tokens = tokenize(text, 'oracle');
  const word = (i) => tokens[i]?.word;
  if (word(0) !== 'CREATE') return text;
  let i = 1;
  while (['GLOBAL', 'PRIVATE', 'TEMPORARY'].includes(word(i))) i++;
  if (word(i++) !== 'TABLE') return text;
  if (word(i) === 'IF' && word(i + 1) === 'NOT' && word(i + 2) === 'EXISTS')
    i += 3;
  i += word(i + 1) === '.' ? 3 : 1;
  if (word(i) !== '(') return text;

  const slots = [];
  let depth = 1;
  let first = i + 1;
  while (++i < tokens.length) {
    const token = word(i);
    if (token === ';') return text;
    if (depth === 1 && (token === ',' || token === ')')) {
      if (first === i) return text;
      if (constraintAt(tokens, first)) {
        const start = tokens[first].start;
        const end = tokens[i - 1].end;
        slots.push({ start, end, clause: text.slice(start, end) });
      }
      first = i + 1;
    }
    if (token === '(') depth++;
    if (token === ')' && --depth === 0) break;
  }
  if (depth || slots.length < 2) return text;

  const sorted = slots
    .map(({ clause }) => ({ clause, key: keyFor(clause) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  let result = '';
  let offset = 0;
  for (const [index, slot] of slots.entries()) {
    result += text.slice(offset, slot.start) + sorted[index].clause;
    offset = slot.end;
  }
  return result + text.slice(offset);
}
