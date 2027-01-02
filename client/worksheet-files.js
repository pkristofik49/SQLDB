import { watch, onBeforeUnmount } from 'vue';
import { api } from './api';
import { demoMode } from '../demo/mode';
import { validTitle, worksheetTitle } from '../shared/worksheet-name';
import { requestText } from './dialog';
import { t } from './preferences';

const path = (file) => '/worksheet-files/' + encodeURIComponent(file);
const journal = (file) => 'sqldb-pending:' + file;

// Keep a disk file for offline PWA use, separate from the localStorage index.
async function offlineFile(file, create = false) {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('worksheets', { create });
  return dir.getFileHandle(file, { create });
}
export async function cacheFile(file, sql) {
  if (demoMode) return;
  try {
    const handle = await offlineFile(file, true);
    const stream = await handle.createWritable();
    await stream.write(sql);
    await stream.close();
  } catch {
    // Private browsing may disable the offline file system.
  }
}
async function readFile(item) {
  if (!item || typeof item !== 'object') return item;
  const { file } = item;
  if (!file || typeof item.sql === 'string') return item;
  try {
    const pending = JSON.parse(localStorage.getItem(journal(file)));
    if (typeof pending?.sql === 'string')
      return { ...item, ...pending, pending: true };
    const data = await api(path(file), { signal: AbortSignal.timeout(6000) });
    if (typeof data.sql !== 'string') throw new Error();
    await cacheFile(file, data.sql);
    return { ...item, ...data };
  } catch {
    try {
      const handle = await offlineFile(file);
      const sql = await (await handle.getFile()).text();
      return { ...item, sql };
    } catch {
      return { ...item, sql: '', fileError: true };
    }
  }
}

export async function readWorksheets() {
  try {
    const index = JSON.parse(localStorage.getItem('sqldb-tabs'));
    if (Array.isArray(index) && index.length <= 20)
      return await Promise.all(index.map(readFile));
  } catch {}
  return null;
}

export function useWorksheetFiles(worksheets, active, notify) {
  const entries = new Map();
  // A UUID with dashes in the tab index triggers legacy ID migration.
  const newFile = () => 'w-' + crypto.randomUUID().replaceAll('-', '');
  function metadata(doc) {
    return {
      projectId: doc.projectId,
      connectionId: doc.connectionId,
      revision: doc.revision,
      title: worksheetTitle(doc),
      custom: doc.customName,
      reserved: doc.revision ? undefined : reservedNames(doc),
    };
  }
  function siblings(doc) {
    return worksheets.value.filter(
      (other) =>
        other !== doc &&
        other.projectId === doc.projectId &&
        other.connectionId === doc.connectionId,
    );
  }
  function reservedNames(doc) {
    return siblings(doc)
      .filter((other) => !other.revision && other.fileName)
      .map((other) => worksheetTitle(other).toLowerCase());
  }
  async function suggestName(doc) {
    if (doc.customName || doc.revision) return;
    const reserved = reservedNames(doc);
    let number = 1;
    while (reserved.includes('sqleditor_' + number)) number++;
    doc.fileName = 'sqleditor_' + number + '.sql';
    if (doc.sql.trim() || demoMode) return;
    const { file, connectionId, projectId } = doc;
    try {
      const { names } = await api('/worksheet-files/suggest', {
        method: 'POST',
        body: { connectionId, projectId },
      });
      if (doc.file !== file || doc.customName || doc.revision || doc.saving)
        return;
      const taken = reservedNames(doc);
      const name = names.find((item) => !taken.includes(item.slice(0, -4)));
      if (name) doc.fileName = name;
    } catch {
      // Offline drafts keep the local suggestion until the first write.
    }
  }
  function duplicate(doc, name) {
    return siblings(doc).some(
      (other) => worksheetTitle(other).toLowerCase() === name.toLowerCase(),
    );
  }
  async function renameTab(doc) {
    if (doc.fileReadOnly) return notify('editor.readOnly');
    if (!doc.file || doc.fileError) return notify('workspace.loadFailed');
    const extension = doc.fileName?.match(/\.[^.]+$/)?.[0] || '.sql';
    await requestText(
      t('workspace.renameHint', { extension }),
      'workspace.rename',
      async (value) => {
        const name = value.trim();
        const title = name.toLowerCase().endsWith(extension.toLowerCase())
          ? name.slice(0, -extension.length)
          : name;
        if (!validTitle(title)) return t('workspace.invalidTitle');
        if (title === worksheetTitle(doc)) return '';
        if (duplicate(doc, title)) return t('workspace.nameTaken');
        await flush(doc);
        if (doc.saving && doc.revision) return t('workspace.saveFailed');
        try {
          const data = await api(path(doc.file) + '/rename', {
            method: 'POST',
            body: { ...metadata(doc), title },
          });
          doc.fileName = data.fileName ?? title + extension;
          doc.customName = true;
          doc.filePath = data.filePath;
          if (doc.saving) await flush(doc);
          return '';
        } catch (error) {
          return t(
            error.status === 409
              ? 'workspace.nameTaken'
              : 'workspace.renameFailed',
          );
        }
      },
      { initial: worksheetTitle(doc), label: 'workspace.fileName' },
    );
  }
  function backup(doc) {
    try {
      const data = { sql: doc.sql, revision: doc.revision };
      localStorage.setItem(journal(doc.file), JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }
  function fork(doc, state) {
    const old = doc.file;
    doc.file = newFile();
    if (state.connectionId === doc.connectionId) {
      doc.customName = false;
      doc.fileName = undefined;
    }
    doc.filePath = undefined;
    doc.revision = null;
    suggestName(doc);
    state.saved = undefined;
    state.connectionId = doc.connectionId;
    doc.noBackup = !backup(doc);
    if (!doc.noBackup) {
      try {
        localStorage.removeItem(journal(old));
      } catch {}
    }
  }
  async function flush(doc) {
    const state = entries.get(doc);
    if (!state || doc.fileError) return;
    clearTimeout(state.timer);
    if (state.writing) {
      await state.writing;
      if (doc.saving && !doc.saveFailed) return flush(doc);
      return;
    }
    if (!state.connectionId && doc.connectionId) {
      if (doc.fromExplorer) state.connectionId = doc.connectionId;
      else fork(doc, state);
    }
    if (!doc.revision && !doc.sql.trim()) state.saved = doc.sql;
    if (state.saved === doc.sql) {
      doc.saveFailed = false;
      doc.saving = false;
      try {
        localStorage.removeItem(journal(doc.file));
      } catch {}
      return;
    }
    state.dirtySince = null;
    const sql = doc.sql;
    const file = doc.file;
    state.writing = (async () => {
      try {
        const data = await api(path(file), {
          method: 'PUT',
          body: { sql, ...metadata(doc) },
          signal: AbortSignal.timeout(10000),
        });
        if (!data.revision) throw new Error();
        doc.revision = data.revision;
        doc.filePath = data.filePath;
        if (data.fileName) doc.fileName = data.fileName;
        if (data.file && data.file !== file) {
          doc.file = data.file;
          if (sql !== doc.sql && backup(doc)) {
            try {
              localStorage.removeItem(journal(file));
            } catch {}
          }
        }
        state.forked = false;
        doc.noBackup = false;
        state.saved = sql;
        doc.saveFailed = false;
        await cacheFile(doc.file, sql);
        if (sql === doc.sql) {
          doc.saving = false;
          try {
            localStorage.removeItem(journal(file));
          } catch {}
        }
      } catch (error) {
        if (
          error.status === 409 &&
          !state.forked &&
          (doc.revision || !doc.customName)
        ) {
          state.forked = true;
          fork(doc, state);
          notify('workspace.fileConflict');
        } else {
          backup(doc);
          if (!doc.saveFailed) notify('workspace.saveFailed');
          doc.saveFailed = true;
        }
      }
    })();
    await state.writing;
    state.writing = null;
    if (
      doc.file !== file ||
      sql !== doc.sql ||
      (!state.connectionId && doc.connectionId)
    )
      return flush(doc);
    if (doc.saveFailed && entries.has(doc))
      state.timer = setTimeout(() => flush(doc), 15000);
  }
  watch(
    () => worksheets.value.map((doc) => [doc, doc.sql, doc.connectionId]),
    (items) => {
      for (const [doc, sql, connectionId] of items) {
        if (doc.fileError) continue;
        let entry = entries.get(doc);
        if (!entry) {
          const saved = doc.revision && !doc.pending ? sql : undefined;
          if (!doc.file) {
            doc.file = newFile();
            suggestName(doc);
          }
          doc.revision ??= null;
          entry = { saved, connectionId };
          entries.set(doc, entry);
          if (doc.pending && doc.revision) doc.noBackup = !backup(doc);
        }
        if (!entry.connectionId && connectionId) {
          doc.saving = true;
          flush(doc);
          continue;
        }
        if (entry.last === sql) continue;
        entry.last = sql;
        clearTimeout(entry.timer);
        if (!doc.revision && !sql.trim() && !entry.writing) {
          flush(doc);
          continue;
        }
        if (!doc.revision && sql.trim()) doc.noBackup = !backup(doc);
        doc.saving = entry.saved !== sql || !!entry.writing;
        if (!doc.saving && doc.saveFailed) flush(doc);
        if (doc.saving) {
          // Checkpoint long typing sessions even without a pause.
          const now = Date.now();
          entry.dirtySince ??= now;
          const delay = Math.min(650, entry.dirtySince + 5000 - now);
          const firstSave = !doc.revision && !doc.saveFailed;
          entry.timer = setTimeout(() => flush(doc), firstSave ? 0 : delay);
        } else entry.dirtySince = null;
      }
      for (const [doc, state] of entries) {
        if (worksheets.value.includes(doc)) continue;
        clearTimeout(state.timer);
        entries.delete(doc);
      }
    },
    { immediate: true },
  );
  watch(active, (_, old) => {
    if (old) flush(old);
  });
  function sync() {
    for (const doc of entries.keys()) {
      if (!doc.saving) continue;
      backup(doc);
      flush(doc);
    }
  }
  function hide() {
    if (document.hidden) sync();
  }
  window.addEventListener('pagehide', sync);
  window.addEventListener('online', sync);
  document.addEventListener('visibilitychange', hide);
  onBeforeUnmount(() => {
    sync();
    window.removeEventListener('pagehide', sync);
    window.removeEventListener('online', sync);
    document.removeEventListener('visibilitychange', hide);
    for (const state of entries.values()) clearTimeout(state.timer);
    entries.clear();
  });
  return { flush, renameTab };
}
