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

const levels = {
  type: ['type'],
  status: ['status'],
  statusType: ['status', 'type'],
  typeStatus: ['type', 'status'],
};
export const groupingModes = Object.keys(levels);

export function groupResults(rows, mode, closed, limit) {
  const fields = levels[mode];
  const ids = [];
  function group(items, depth, parent) {
    const field = fields[depth];
    const buckets = new Map();
    for (const row of items) {
      const value = row[field];
      if (!buckets.has(value)) buckets.set(value, []);
      buckets.get(value).push(row);
    }
    return Array.from(buckets, ([value, rows]) => {
      // Include the parent so sibling branches can fold independently.
      const id = JSON.stringify([parent?.id, field, value]);
      ids.push(id);
      const node = { id, field, value, depth, rows };
      if (parent) node.parent = { field: parent.field, value: parent.value };
      if (depth + 1 < fields.length)
        node.children = group(rows, depth + 1, node);
      return node;
    });
  }
  const roots = group(rows, 0);
  const visible = [];
  let count = 0;
  function show(groups) {
    for (const node of groups) {
      if (count >= limit) return true;
      visible.push(node);
      if (closed.has(node.id)) continue;
      if (node.children) {
        if (show(node.children)) return true;
        continue;
      }
      for (const row of node.rows) {
        if (count >= limit) return true;
        visible.push({ row, depth: fields.length });
        count++;
      }
    }
    return false;
  }
  const more = show(roots);
  return {
    visible,
    more,
    ids,
    allClosed: roots.every((g) => closed.has(g.id)),
  };
}
