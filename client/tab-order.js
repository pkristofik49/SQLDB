import { ref } from 'vue';

const storageKey = 'sqldb-tab-order';

function loadOrder() {
  try {
    return new Map(JSON.parse(localStorage.getItem(storageKey)));
  } catch {
    return new Map();
  }
}

export function useTabOrder(moveDocuments) {
  const orders = ref(loadOrder());
  const drag = ref(null);
  const target = ref(null);

  function ordered(row, items, key) {
    const saved = orders.value.get(row);
    if (!Array.isArray(saved)) return items;
    const rank = new Map(saved.map((id, i) => [id, i]));
    const index = (item) => rank.get(item[key]) ?? saved.length;
    return [...items].sort((a, b) => index(a) - index(b));
  }

  function reset() {
    drag.value = null;
    target.value = null;
  }

  function move(row, keys, from, to) {
    const next = [...keys];
    next.splice(to, 0, ...next.splice(from, 1));
    if (row === 'documents') return moveDocuments(next);
    orders.value.set(row, next);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...orders.value]));
    } catch {
      // Keep the new order in memory when browser storage is unavailable.
    }
  }

  // All three rows use the same move-to-position interaction. Never transfer
  // account details or SQL text through the browser's drag payload.
  function draggable(row, items, key, item) {
    const id = item[key];
    const source = drag.value?.row === row ? drag.value : null;
    const from = source ? items.findIndex((i) => i[key] === source.id) : -1;
    const to = source ? items.indexOf(item) : -1;
    const valid = from >= 0 && to >= 0 && from !== to;
    const over = valid && target.value === id;
    return {
      draggable: true,
      class: {
        'dragging-tab': source?.id === id,
        'drop-left': over && from > to,
        'drop-right': over && from < to,
      },
      onDragstart(event) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-sqldb-tab', 'move');
        drag.value = { row, id };
      },
      onDragover(event) {
        if (!valid) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        target.value = id;
      },
      onDragleave(event) {
        if (over && !event.currentTarget.contains(event.relatedTarget))
          target.value = null;
      },
      onDrop(event) {
        if (!valid) return;
        event.preventDefault();
        move(
          row,
          items.map((i) => i[key]),
          from,
          to,
        );
        reset();
      },
      onDragend: reset,
    };
  }
  return { ordered, draggable };
}
