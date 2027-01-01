import { ref } from 'vue';

// Use the rendered order across schemas, excluding branches sliding closed.
function visibleRows(tree) {
  return Array.from(tree.querySelectorAll('.object-name:not([inert] *)'));
}

async function writeNames(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and insecure origins may lack the Clipboard API.
    const focused = document.activeElement;
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;top:0;left:-10000px';
    document.body.append(field);
    try {
      field.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
      focused?.focus({ preventScroll: true });
    }
  }
}

export async function copyExplorerSelection(event, notify) {
  if (event.defaultPrevented) return;
  if (
    event.type === 'keydown' &&
    (!(event.ctrlKey || event.metaKey) ||
      event.altKey ||
      event.shiftKey ||
      event.isComposing ||
      event.key.toLowerCase() !== 'c')
  )
    return;
  const rows = visibleRows(event.currentTarget).filter(
    (row) => row.getAttribute('aria-pressed') === 'true',
  );
  if (!rows.length) return;
  event.preventDefault();
  const text = rows.map((row) => row.getAttribute('aria-label')).join('\n');
  if (event.clipboardData) event.clipboardData.setData('text/plain', text);
  else if (!(await writeNames(text))) return notify('explorer.copyUnavailable');
  notify('explorer.selectionCopied', { count: rows.length });
}

export function createExplorerSelection() {
  const keys = ref(new Set());
  const key = ({ schema, type, name }) => JSON.stringify([schema, type, name]);
  let anchor;

  function reset(object) {
    anchor = object ? key(object) : null;
    keys.value = new Set(anchor ? [anchor] : []);
  }

  function pick(event, object) {
    const row = event.currentTarget;
    row.focus({ preventScroll: true });
    const additive = event.ctrlKey || event.metaKey;
    const target = key(object);
    if (event.shiftKey && anchor) {
      const rows = visibleRows(row.closest('.database-tree'));
      const start = rows.findIndex((item) => item.dataset.objectKey === anchor);
      const end = rows.indexOf(row);
      if (start >= 0 && end >= 0) {
        const next = new Set(additive ? keys.value : []);
        for (let i = Math.min(start, end); i <= Math.max(start, end); i++) {
          if (!rows[i].disabled) next.add(rows[i].dataset.objectKey);
        }
        keys.value = next;
        return;
      }
    }
    if (!additive) return reset(object);
    anchor = target;
    if (!keys.value.delete(target)) keys.value.add(target);
  }

  return { key, pick, reset, has: (object) => keys.value.has(key(object)) };
}
