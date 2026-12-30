// Identify previous rows independently of status. If a missing object
// appears on the other side it must be included in the next comparison.
export function selectedScope(rows, checked) {
  const keys = new Set();
  const reserved = new Set();
  const key = (type, name) => JSON.stringify([type, name]);
  const sides = ['source', 'target'];
  let system = false;
  for (const row of rows) {
    for (const side of sides) {
      const item = row[side];
      if (!item) continue;
      if (checked.has(row)) {
        keys.add(key(row.type, item.name));
        if (row.systemIndex) system = true;
      } else if (row.type === 'INDEX') reserved.add(key(side, item.name));
    }
  }
  function includes(row) {
    return sides.some(
      (side) => row[side] && keys.has(key(row.type, row[side].name)),
    );
  }
  function candidates(rows) {
    const result = [];
    for (const row of rows) {
      if (row.type !== 'INDEX') {
        if (includes(row)) result.push(row);
        continue;
      }
      // A regenerated SYS_ index may have acquired a new number, but
      // an index belonging to an untouched row must not be used twice.
      const copy = { type: row.type };
      for (const side of sides) {
        const item = row[side];
        if (!item || reserved.has(key(side, item.name))) continue;
        if (
          keys.has(key(row.type, item.name)) ||
          (system && item.name.startsWith('SYS_'))
        )
          copy[side] = item;
      }
      if (copy.source || copy.target) result.push(copy);
    }
    return result;
  }
  return { candidates, includes };
}

export function groupResults(rows, mode, closed, limit) {
  const groups = new Map();
  for (const row of rows) {
    const status = mode === 'type' ? null : row.status;
    const type = mode === 'status' ? null : row.type;
    const id = JSON.stringify([status, type]);
    if (!groups.has(id)) groups.set(id, { id, status, type, rows: [] });
    groups.get(id).rows.push(row);
  }
  const visible = [];
  let count = 0;
  let more = false;
  for (const group of groups.values()) {
    if (count >= limit) {
      more = true;
      break;
    }
    visible.push(group);
    if (closed.has(group.id)) continue;
    for (const row of group.rows) {
      if (count >= limit) {
        more = true;
        break;
      }
      visible.push({ row });
      count++;
    }
  }
  return { visible, more, ids: [...groups.keys()] };
}
