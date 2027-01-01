import { tokenize } from '../sql-statements.js';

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

// Split only on top-level separators. Types, expressions and keys can all
// contain commas. Offsets also let migrations reuse the original SQL.
export function tableBody(text, engine) {
  const tokens = tokenize(text, engine);
  const word = (i) => tokens[i]?.word;
  if (word(0) !== 'CREATE') return null;
  let i = 1;
  while (['GLOBAL', 'PRIVATE', 'TEMPORARY', 'TEMP'].includes(word(i))) i++;
  if (word(i++) !== 'TABLE') return null;
  if (word(i) === 'IF' && word(i + 1) === 'NOT' && word(i + 2) === 'EXISTS')
    i += 3;
  i += word(i + 1) === '.' ? 3 : 1;
  if (word(i) !== '(') return null;

  const slots = [];
  let depth = 1;
  let first = i + 1;
  while (++i < tokens.length) {
    const token = word(i);
    if (token === ';') return null;
    if (depth === 1 && (token === ',' || token === ')')) {
      if (first === i) return null;
      const start = tokens[first].start;
      const end = tokens[i - 1].end;
      slots.push({
        start,
        end,
        clause: text.slice(start, end),
        constraint: constraintAt(tokens, first),
      });
      first = i + 1;
    }
    if (token === '(') depth++;
    if (token === ')' && --depth === 0) break;
  }
  return depth ? null : { slots, end: tokens[i].end };
}

// Move complete clauses between constraint slots, leaving the commas,
// column definitions and everything after the table body in place.
export function sortTableConstraints(text, keyFor) {
  if (!/\b(?:PRIMARY|FOREIGN|UNIQUE|CHECK)\b/i.test(text)) return text;
  const body = tableBody(text, 'oracle');
  const slots = body?.slots.filter((slot) => slot.constraint);
  if (!slots || slots.length < 2) return text;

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
