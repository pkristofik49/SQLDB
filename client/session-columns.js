import { adapters } from './adapters.js';
import { computed, reactive } from 'vue';
import { t } from './preferences';

const layouts = reactive(new Map());
const translated = new Set([
  'username',
  'schemaname',
  'status',
  'machine',
  'osuser',
  'program',
  'type',
  'server',
  'terminal',
  'event',
  'mode',
  'database',
]);

export function columnTitle(key, engine) {
  if (key === 'sid') return adapters[engine]?.sessions.sidLabel ?? 'SID';
  if (key === 'serial_no') return 'Serial#';
  if (key === 'username' && adapters[engine]?.sessions.local)
    return t('monitor.localAccount');
  return translated.has(key) ? t(`monitor.${key}`) : key.toUpperCase();
}

export function gridKeys(row, engine) {
  return Object.keys(row ?? {}).filter(
    (key) => !adapters[engine]?.sessions.hiddenColumns.includes(key),
  );
}

function readLayout(key) {
  if (!layouts.has(key)) {
    let layout = [];
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(saved)) layout = saved;
    } catch {}
    layouts.set(key, layout);
  }
  return layouts.get(key);
}

export function useSessionColumns(engine, ui, rows) {
  const key = computed(() => `sqldb-columns-${engine}-${ui.view}`);
  const available = computed(() => gridKeys(rows.value[0], engine));
  const layout = computed(() => {
    const remaining = new Set(available.value);
    const items = [];
    for (const item of readLayout(key.value)) {
      if (remaining.delete(item?.name))
        items.push({ name: item.name, visible: item.visible !== false });
    }
    for (const name of remaining) items.push({ name, visible: true });
    return items;
  });
  const columns = computed(() => {
    const chosen = layout.value.filter((c) => c.visible).map((c) => c.name);
    return chosen.length ? chosen : available.value;
  });
  function save(items) {
    localStorage.setItem(key.value, JSON.stringify(items));
    layouts.set(key.value, items);
  }
  return { available, layout, columns, save };
}
