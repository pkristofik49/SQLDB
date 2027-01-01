import { statementsFromCursorLine } from './sql-statements.js';

export function moveBreakpoints(points, before, after) {
  if (!points.size) return points;
  const old = before.split('\n');
  const lines = after.split('\n');
  const delta = lines.length - old.length;
  if (!delta) return points;
  let first = 0;
  while (first < old.length && old[first] === lines[first]) first++;
  let tail = 0;
  while (
    tail < Math.min(old.length, lines.length) - first &&
    old.at(-1 - tail) === lines.at(-1 - tail)
  )
    tail++;
  const moved = new Set();
  for (const line of points) {
    if (line > old.length - tail) moved.add(line + delta);
    else if (line <= lines.length - tail) moved.add(line);
  }
  return moved;
}

export function scriptPlan(tab, cursor) {
  const resume = tab.paused?.cursor === cursor ? tab.paused : null;
  const from = resume?.from ?? cursor;
  const offset = resume?.index ?? 0;
  const all = statementsFromCursorLine(tab.sql, from, tab.databaseType);
  const starts = [0];
  for (let i = 0; i < tab.sql.length; i++)
    if (tab.sql[i] === '\n') starts.push(i + 1);
  let row = 0;
  while (starts[row + 1] <= from) row++;
  if (offset) while (starts[row] < all[offset - 1].caret) row++;

  // Consume each line once, even when it contains several statements.
  function stopBefore(index) {
    const end = all[offset + index].caret;
    while (starts[row] < end) {
      const position = starts[row++];
      if ((!resume || index > 0) && tab.breakpoints.has(row))
        return { cursor: position, line: row, from, index: offset + index };
    }
    return null;
  }
  return { statements: all.slice(offset), stopBefore };
}
