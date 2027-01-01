import { limits } from '../shared/runtime-limits.js';
import { translate } from '../shared/i18n.js';
import { connectAdapter } from './adapters.js';

// The worker serializes requests, but transactions span multiple requests.
// Keep the original connection for tools, read-only and legacy clients.
export async function connectWorksheets(profile, password, activity) {
  const main = await connectAdapter(profile, password, activity);
  if (profile.readOnly) password = undefined;
  const windows = new Map();
  let running;

  async function getWindow(id) {
    if (!windows.has(id)) {
      if (windows.size >= limits.windows)
        throw new Error(translate('cs', 'editor.invalidWindow'));
      const settings = { ...profile };
      const adapter = await connectAdapter(settings, password, activity);
      windows.set(id, { adapter, settings });
    }
    return windows.get(id);
  }

  return {
    ...main,
    updatePassword(value) {
      if (!profile.readOnly) password = value;
    },
    async cancelQuery(id, queryId) {
      const current = running;
      if (!current || current.id !== id || current.queryId !== queryId)
        return false;
      if (!current.adapter) {
        current.skip = true;
        return true;
      }
      current.cancel ??= current.adapter.interrupt(() => running === current);
      return current.cancel;
    },
    async execute(
      sql,
      limit,
      id,
      autoCommit = profile.autoCommit,
      serverOutput,
      queryId,
      readOnly = false,
    ) {
      const current = { id, queryId };
      running = current;
      const run = (adapter) => {
        current.adapter = adapter;
        return adapter.executeWithOutput && serverOutput
          ? adapter.executeWithOutput(sql, limit, readOnly)
          : adapter.execute(sql, limit, [], 'user', readOnly);
      };
      let entry;
      try {
        if (profile.readOnly || id === undefined) return await run(main);
        entry = await getWindow(id);
        const { adapter, settings } = entry;
        if (current.skip)
          throw new Error(translate('cs', 'editor.queryCancelled'));
        if (readOnly && adapter.inTransaction())
          throw new Error(translate('cs', 'editor.readOnlyPending'));
        if (
          autoCommit !== false &&
          settings.autoCommit === false &&
          adapter.inTransaction()
        )
          throw new Error(translate('cs', 'editor.pendingTransaction'));
        settings.autoCommit = !readOnly && autoCommit;
        const result = await run(adapter);
        return { ...result, transactionActive: adapter.inTransaction() };
      } catch (error) {
        if (entry) error.transactionActive = entry.adapter.inTransaction();
        throw error;
      } finally {
        running = null;
        // A delayed interrupt must never reach the next statement.
        await current.cancel?.catch(() => {});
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
