const definition = 'sqldb-definition-options:oracle:';
const tabs = 'sqldb-tabs';
const order = 'sqldb-tab-order';
const uuid = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/i;

function updateArray(storage, key, convert) {
  try {
    const raw = storage.getItem(key);
    const items = JSON.parse(raw);
    if (!Array.isArray(items)) return;
    const updated = JSON.stringify(items.map(convert));
    if (updated !== raw) storage.setItem(key, updated);
  } catch {
    // Don't overwrite unreadable settings or discard unrelated drafts.
  }
}

export async function migrateWorkspaceIds(storage, load) {
  const keys = Array.from({ length: storage.length }, (_, i) =>
    storage.key(i),
  ).filter((key) => key?.startsWith(definition) && uuid.test(key));
  if (!keys.length && ![tabs, order].some((k) => uuid.test(storage.getItem(k))))
    return;
  const rows = await load();
  const mapping = (type) =>
    new Map(
      rows
        .filter((row) => row.entity === type && uuid.test(row.old_id))
        .map((row) => [row.old_id, String(row.new_id)]),
    );
  const connections = mapping('connections');
  const projects = mapping('projects');
  const connection = (id) => connections.get(id) ?? id;
  const project = (id) => projects.get(id) ?? id;
  updateArray(storage, tabs, (tab) => {
    if (!tab || typeof tab !== 'object') return tab;
    tab.projectId = project(tab.projectId);
    if (connections.has(tab.connectionId)) {
      tab.connectionId = connection(tab.connectionId);
      // The proxy target includes its parent ID. Never replace SQL text
      // or derive a new target from a potentially changed live profile.
      try {
        const parts = JSON.parse(tab.target);
        if (parts?.[0] === 'oracle' && connections.has(parts[8])) {
          parts[8] = connection(parts[8]);
          tab.target = JSON.stringify(parts);
        }
      } catch {
        // Keep unrecognized targets detached.
      }
    }
    return tab;
  });
  updateArray(storage, order, ([key, ids]) => {
    if (key === 'projects') return [key, ids.map(project)];
    const prefix = 'connections:';
    if (!key.startsWith(prefix)) return [key, ids];
    return [prefix + project(key.slice(prefix.length)), ids.map(connection)];
  });
  for (const key of keys) {
    const id = key.slice(definition.length).split(':')[0];
    if (!connections.has(id)) continue;
    const next = key.replace(id, connection(id));
    if (storage.getItem(next) == null)
      storage.setItem(next, storage.getItem(key));
    storage.removeItem(key);
  }
}

export async function prepareWorkspace() {
  try {
    await migrateWorkspaceIds(localStorage, async () => {
      const response = await fetch('/api/legacy-ids', {
        signal: AbortSignal.timeout(5000),
      });
      return response.ok ? response.json() : [];
    });
  } catch {
    // Offline or restricted storage. Retry when the app is opened again.
  }
}
