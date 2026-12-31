import { translate } from '../shared/i18n.js';
import { connectAdapter } from './adapters.js';

// The worker serializes requests, but transactions span multiple requests.
// Keep the original connection for tools, read-only and legacy clients.
export async function connectWorksheets(profile, password, activity) {
  const main = await connectAdapter(profile, password, activity);
  if (profile.readOnly) password = undefined;
  const windows = new Map();

  async function getWindow(id) {
    if (!windows.has(id)) {
      if (windows.size >= 20)
        throw new Error(translate('cs', 'editor.invalidWindow'));
      const settings = { ...profile };
      const adapter = await connectAdapter(settings, password, activity);
      windows.set(id, { adapter, settings });
    }
    return windows.get(id);
  }

  return {
    ...main,
    async execute(
      sql,
      limit,
      id,
      autoCommit = profile.autoCommit,
      serverOutput,
    ) {
      const run = (adapter) =>
        profile.type === 'oracle' && serverOutput
          ? adapter.executeWithOutput(sql, limit)
          : adapter.execute(sql, limit);
      if (profile.readOnly || id === undefined) return run(main);
      const { adapter, settings } = await getWindow(id);
      try {
        if (
          autoCommit !== false &&
          settings.autoCommit === false &&
          adapter.inTransaction()
        )
          throw new Error(translate('cs', 'editor.pendingTransaction'));
        settings.autoCommit = autoCommit;
        const result = await run(adapter);
        return { ...result, transactionActive: adapter.inTransaction() };
      } catch (error) {
        error.transactionActive = adapter.inTransaction();
        throw error;
      }
    },
    exportKey(table, id) {
      if (profile.readOnly || id === undefined) return main.exportKey(table);
      if (!windows.has(id))
        throw new Error(translate('cs', 'export.connectionClosed'));
      return windows.get(id).adapter.exportKey(table);
    },
    exportRows(sql, id) {
      if (profile.readOnly || id === undefined) return main.exportRows(sql);
      if (!windows.has(id))
        throw new Error(translate('cs', 'export.connectionClosed'));
      return windows.get(id).adapter.exportRows(sql);
    },
    async releaseWorksheet(id) {
      const entry = windows.get(id);
      if (!entry) return;
      await entry.adapter.close();
      windows.delete(id);
    },
  };
}
