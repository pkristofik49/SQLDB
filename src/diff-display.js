import { alignLines, comparisonKeys } from './comparison.js';
import { highlightSql } from './sql-highlight.js';

// Keep aligned row indexes (including gaps) so navigation and original
// line numbers work even when multiple context windows overlap.
export function contextRows(aligned, compact) {
  const rows = [];
  let last = -1;
  for (let i = 0; i < aligned.length; i++) {
    if (compact && !aligned[i][2]) continue;
    const start = compact ? Math.max(last + 1, i - 3) : i;
    const end = compact ? Math.min(aligned.length - 1, i + 3) : i;
    if (start > last + 1) rows.push({ skip: start - last - 1 });
    for (let j = start; j <= end; j++)
      rows.push({ index: j, pair: aligned[j] });
    last = end;
  }
  if (last + 1 < aligned.length) rows.push({ skip: aligned.length - last - 1 });
  return rows;
}

// Map normalized SQL characters back to UTF-16 offsets in the original.
// Ignored schema names, spaces and comments must not get marked as edits.
function characters(side, needed) {
  const lines = new Map();
  let line = 0;
  function collect(token, value, end) {
    let pos = end - token.length;
    const unquote =
      value &&
      token.startsWith('"') &&
      !value.startsWith('"') &&
      token.length === value.length + 2;
    const normalized = value.length === token.length || unquote ? value : token;
    let offset = 0;
    for (const char of token) {
      if (char === '\n') line++;
      else if (
        value &&
        needed.has(line) &&
        (!unquote || (offset > 0 && pos < end - 1))
      ) {
        if (!lines.has(line)) lines.set(line, []);
        const i = unquote ? offset - 1 : offset;
        lines.get(line).push({
          pos,
          size: char.length,
          key: normalized.slice(i, i + char.length),
        });
      }
      pos += char.length;
      offset += char.length;
    }
  }
  comparisonKeys(...side.args, collect);
  return lines;
}

export function paintDifferences(sides, aligned) {
  const edits = aligned.filter((pair) => pair[2]);
  const chars = sides.map((side, k) =>
    edits.length
      ? characters(side, new Set(edits.map((pair) => pair[k])))
      : new Map(),
  );
  const marks = [[], []];
  for (const pair of edits) {
    const lines = chars.map((map, k) => map.get(pair[k]) ?? []);
    const keys = lines.map((line) => line.map((c) => c.key));
    for (const change of alignLines(keys[0], keys[1])) {
      if (!change[2]) continue;
      for (let k = 0; k < 2; k++) {
        const c = lines[k][change[k]];
        if (!c) continue;
        const previous = marks[k].at(-1);
        if (previous?.[1] === c.pos) previous[1] += c.size;
        else marks[k].push([c.pos, c.pos + c.size]);
      }
    }
  }
  sides.forEach((side, k) => {
    const [text, engine] = side.args;
    side.html = highlightSql(text, engine, true, marks[k]).split('\n');
  });
}
