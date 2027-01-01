import { tokenize } from '../sql-statements.js';

// Keep the exact integer spelling. Oracle sequence values can exceed the
// safe integer range, and quoted identifiers can contain clause names.
function parseSequence(text) {
  const tokens = tokenize(text, 'oracle');
  const word = (i) => tokens[i]?.word;
  if (word(0) !== 'CREATE' || word(1) !== 'SEQUENCE') return null;
  const name = word(3) === '.' ? 4 : 2;
  if (!tokens[name]) return null;
  const parts = {};
  for (let i = name + 1; i < tokens.length; i++) {
    if (word(i) === ';' && i !== tokens.length - 1) return null;
    const current = word(i) === 'START' && word(i + 1) === 'WITH';
    const minimum = word(i) === 'MINVALUE' || word(i) === 'NOMINVALUE';
    if (!current && !minimum) continue;
    const key = current ? 'compareCurrent' : 'compareMin';
    const start = tokens[i].start;
    let end = tokens[current ? i + 1 : i].end;
    if (word(i) !== 'NOMINVALUE') {
      const number = text.slice(end).match(/^\s+[+-]?\s*\d+\b/);
      if (!number) return null;
      end += number[0].length;
    }
    parts[key] = { start, end, clause: text.slice(start, end) };
  }
  return { nameEnd: tokens[name].end, parts };
}

// Remove excluded clauses for comparison. In a recreation preview, keep
// the target's excluded settings instead of resetting them to defaults.
function rewrite(text, parsed, flags, target) {
  let result = '';
  let offset = target ? parsed.nameEnd : 0;
  for (const [key, part] of Object.entries(parsed.parts)) {
    if (flags[key]) continue;
    const before = text.slice(offset, part.start);
    if (target) {
      if (!target.parts[key]) return null;
      result += before + target.parts[key].clause;
    } else result += before.trimEnd();
    offset = part.end;
  }
  return result + text.slice(offset);
}

export function sequenceText(text, flags) {
  const parsed = parseSequence(text);
  return parsed ? rewrite(text, parsed, flags) : text;
}

export function sequencePreview(row, config) {
  if (
    row.type !== 'SEQUENCE' ||
    row.status !== 'different' ||
    !row.source?.sequenceDdl ||
    !row.target?.sequenceDdl
  )
    return null;
  const text = row.source.sequenceDdl;
  const source = parseSequence(text);
  const target = parseSequence(row.target.sequenceDdl);
  if (!source || !target) return null;
  const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
  const name = quote(config.target.schema) + '.' + quote(row.target.name);
  if (!config.sequence.recreate) {
    const options = { ...config.sequence, compareCurrent: false };
    const clauses = (sql, parsed) =>
      rewrite(sql, parsed, options)
        .slice(parsed.nameEnd)
        .replace(/;\s*$/, '')
        .trim();
    const changes = [];
    const tail = clauses(text, source);
    if (tail && tail !== clauses(row.target.sequenceDdl, target))
      changes.push('ALTER SEQUENCE ' + name + ' ' + tail + ';');
    const start = source.parts.compareCurrent?.clause;
    if (
      config.sequence.compareCurrent &&
      start &&
      start !== target.parts.compareCurrent?.clause
    )
      changes.push('ALTER SEQUENCE ' + name + ' RESTART ' + start + ';');
    return changes.join('\n') || null;
  }
  if (!source.parts.compareCurrent) return null;
  if (!config.sequence.compareMin && !source.parts.compareMin) return null;
  const tail = rewrite(text, source, config.sequence, target);
  if (!tail) return null;
  return [
    'DROP SEQUENCE ' + name + ';',
    'CREATE SEQUENCE ' + name + tail.trimEnd().replace(/;$/, '') + ';',
  ].join('\n');
}
