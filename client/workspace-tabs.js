import { adapterFor } from './adapters.js';
import { confirmAction, requestText } from './dialog';
import { computed, ref, watch, inject } from 'vue';
import { cacheFile, useWorksheetFiles } from './worksheet-files';
import { validTitle, worksheetFolders } from '../shared/worksheet-name';
import {
  bindWorksheet,
  connectionTarget,
  createWorksheet,
  restoreWorksheets,
  saveWorksheets,
  worksheetConnection,
} from './workspace';
import { projectAccountLabel } from './connection-tree';
import { t } from './preferences';
import { comparisonSettings } from './comparison';

function recent(items) {
  return items.reduce(
    (best, item) => (!best || item.visit > (best.visit ?? 0) ? item : best),
    null,
  );
}

function sameConnection(a, b) {
  return a.connectionId === b.connectionId && a.target === b.target;
}

export function useWorkspaceTabs({
  defaultSql,
  initializing,
  connections,
  databases,
  notify,
  onSelect,
  onClose,
}) {
  const saved = inject('savedWorksheets');
  let index,
    closed = [];
  try {
    index = Number(localStorage.getItem('sqldb-current-tab'));
    const data = JSON.parse(localStorage.getItem('sqldb-closed-tabs'));
    if (Array.isArray(data)) closed = data;
  } catch {}
  const hidden = ref(new Set(closed));
  const projectKey = (id) => JSON.stringify([id]);
  const groupKey = (id, key) => JSON.stringify([id, key]);
  watch(
    hidden,
    (set) => {
      try {
        localStorage.setItem('sqldb-closed-tabs', JSON.stringify([...set]));
      } catch {}
    },
    { deep: true },
  );
  const empty = (id = '') => ({ ...createWorksheet(0, '', id), empty: true });
  const tabs = ref(restoreWorksheets(saved, defaultSql));
  const tab = ref(tabs.value[index] ?? tabs.value[0] ?? empty());
  let nextId = Math.max(0, ...tabs.value.map((doc) => doc.id)) + 1;
  let visit = 1;
  tab.value.visit = visit;
  const projects = ref([]);
  const visibleProjects = computed(() =>
    [{ id: '', name: t('workspace.general') }, ...projects.value].filter(
      (p) => !hidden.value.has(projectKey(p.id)),
    ),
  );
  const projectId = computed(() => tab.value.projectId);
  const project = computed(() =>
    projects.value.find((item) => item.id === projectId.value),
  );
  const worksheets = computed(() =>
    tabs.value.filter((doc) => typeof doc.sql === 'string'),
  );
  // Watch restored files immediately so edits during startup are not
  // mistaken for their saved contents. Only new files need a profile first.
  const ready = computed(() =>
    initializing.value
      ? worksheets.value.filter((doc) => doc.file)
      : worksheets.value,
  );
  const { flush, renameTab } = useWorksheetFiles(ready, tab, notify);

  function projectFor(profile) {
    return project.value?.connectionIds.includes(profile.id)
      ? projectId.value
      : '';
  }
  function selectTab(item) {
    if (!item.empty) {
      hidden.value.delete(projectKey(item.projectId));
      hidden.value.delete(
        groupKey(item.projectId, item.connectionId || 'unassigned'),
      );
    }
    tab.value = item;
    tab.value.visit = ++visit;
    onSelect(tab.value);
  }
  function newTab(sql, profile, id = projectId.value) {
    if (worksheets.value.length >= 20) return notify('editor.maxTabs');
    const item = createWorksheet(nextId++, sql, id);
    if (profile) bindWorksheet(item, profile);
    tabs.value.push(item);
    selectTab(item);
    return tab.value;
  }
  function openFile(data, id, path) {
    const existing = worksheets.value.find(
      (doc) => doc.file === data.file || doc.filePath === data.filePath,
    );
    if (existing) {
      selectTab(existing);
      return true;
    }
    if (worksheets.value.length >= 20) return notify('editor.maxTabs');
    const project = projects.value.find((item) => item.id === id);
    const item = createWorksheet(nextId++, data.sql, project?.id);
    const folder = path.split('/').slice(-3, -1).join('/');
    const matches = connections.value.filter(
      (profile) =>
        (!project || project.connectionIds.includes(profile.id)) &&
        worksheetFolders(profile).join('/') === folder,
    );
    if (!data.fileReadOnly && matches.length === 1)
      bindWorksheet(item, matches[0]);
    Object.assign(item, {
      file: data.file,
      filePath: data.filePath,
      fileName: data.fileName,
      revision: data.revision,
      fileReadOnly: data.fileReadOnly,
      fromExplorer: true,
      customName: true,
    });
    tabs.value.push(item);
    selectTab(item);
    cacheFile(data.file, item.sql);
    return true;
  }
  function selectConnection(profile, preferredId, id = '') {
    let item = tabs.value.find((entry) => entry.id === preferredId);
    if (preferredId != null && !item) return false;
    const target = connectionTarget(profile);
    if (
      item?.connectionId &&
      (item.connectionId !== profile.id || item.target !== target)
    ) {
      notify('editor.connectionChanged');
      return false;
    }
    const group = worksheets.value.filter((doc) => doc.projectId === id);
    item ??= recent(
      group.filter(
        (doc) => doc.connectionId === profile.id && doc.target === target,
      ),
    );
    item ??= group.find(
      (doc) =>
        !doc.fileError &&
        !doc.fromExplorer &&
        !doc.connectionId &&
        (!doc.sql.trim() || doc.sql === defaultSql),
    );
    if (!item) return !!newTab('', profile, id);
    bindWorksheet(item, profile);
    selectTab(item);
    return true;
  }

  // A changed target must never share a group with its previous worksheets.
  const groups = computed(() => {
    if (hidden.value.has(projectKey(projectId.value))) return [];
    const result = new Map();
    function add(binding, profile, doc) {
      const key = JSON.stringify([binding.connectionId, binding.target]);
      if (!result.has(key)) {
        const state = worksheetConnection(binding, databases.value);
        result.set(key, {
          key,
          // Store only IDs in display preferences, never the full endpoint.
          orderId:
            profile?.id ??
            (binding.connectionId ? `draft:${doc.id}` : 'unassigned'),
          profile,
          name: profile
            ? projectAccountLabel(profile)
            : binding.connectionName || t('editor.unassigned'),
          type: binding.databaseType,
          connected: !!state?.sessionId,
          documents: [],
        });
      }
      if (doc) result.get(key).documents.push(doc);
    }
    const profiles = connections.value.filter((profile) =>
      project.value
        ? project.value.connectionIds.includes(profile.id)
        : databases.value.get(profile.id)?.sessionId,
    );
    const addProfile = (profile) =>
      add(
        {
          connectionId: profile.id,
          target: connectionTarget(profile),
          databaseType: profile.type,
        },
        profile,
      );
    if (project.value) profiles.forEach(addProfile);
    for (const doc of tabs.value) {
      if (doc.projectId !== projectId.value) continue;
      const profile = connections.value.find(
        (p) => p.id === doc.connectionId && connectionTarget(p) === doc.target,
      );
      add(doc, profile, doc);
    }
    if (!project.value) profiles.forEach(addProfile);
    return [...result.values()].filter(
      (item) =>
        item.documents.length ||
        !hidden.value.has(groupKey(projectId.value, item.orderId)),
    );
  });
  const group = computed(() =>
    groups.value.find(
      (item) =>
        item.documents.includes(tab.value) ||
        (tab.value.empty && tab.value.groupKey === item.key),
    ),
  );
  function reorderDocuments(ids) {
    // Replace only this group's slots. Other projects and connections keep
    // their position even when their documents are interleaved in tabs.
    const docs = new Map(group.value.documents.map((doc) => [doc.id, doc]));
    if (ids.length !== docs.size || !ids.every((id) => docs.has(id))) return;
    let index = 0;
    tabs.value = tabs.value.map((doc) =>
      docs.has(doc.id) ? docs.get(ids[index++]) : doc,
    );
  }
  function selectGroup(item) {
    const doc = recent(item.documents);
    if (doc) selectTab(doc);
    else newTab('', item.profile);
  }
  function selectProject(id) {
    hidden.value.delete(projectKey(id));
    const last = recent(tabs.value.filter((doc) => doc.projectId === id));
    if (last) return selectTab(last);
    const entry = projects.value.find((item) => item.id === id);
    const first = entry?.connectionIds
      .filter((key) => !hidden.value.has(groupKey(id, key)))
      .map((key) => connections.value.find((p) => p.id === key))
      .find(Boolean);
    if (!id || first) return newTab('', first, id);
    selectTab(empty(id));
  }

  function openComparison(profile) {
    const state = databases.value.get(profile.id);
    if (!state?.sessionId) return;
    const item = {
      id: nextId++,
      projectId: projectId.value,
      compare: comparisonSettings(state.sessionId, tab.value.object),
    };
    bindWorksheet(item, profile);
    tabs.value.push(item);
    selectTab(item);
  }
  function openTests(profile) {
    const id = projectId.value;
    const existing = tabs.value.find(
      (doc) =>
        doc.tests && doc.projectId === id && sameConnection(doc, tab.value),
    );
    if (existing) return selectTab(existing);
    const item = {
      id: nextId++,
      projectId: id,
      tests: { schema: tab.value.object?.schema, loading: false },
    };
    bindWorksheet(item, profile);
    tabs.value.push(item);
    selectTab(item);
  }
  function openMonitor(profile) {
    const id = projectId.value;
    const existing = tabs.value.find(
      (doc) =>
        doc.monitor && doc.projectId === id && sameConnection(doc, tab.value),
    );
    if (existing) return selectTab(existing);
    const item = {
      id: nextId++,
      projectId: id,
      monitor: {
        view: 'sessions',
        detail: 'sessions',
        selected: '',
        auto: false,
        seconds: 120,
        details: true,
        ratio: 55,
        search: '',
        activeOnly: false,
        hideInternal: false,
        connectedOnly: false,
        connectedBy: adapterFor(profile.type).sessions.connectedBy ?? 'users',
        grouped: !adapterFor(profile.type).sessions.local,
        groupBy: 'program',
        checked: new Set(),
      },
    };
    bindWorksheet(item, profile);
    tabs.value.push(item);
    selectTab(item);
  }

  function openDetail(object, profile) {
    const id = projectFor(profile);
    const target = connectionTarget(profile);
    const existing = tabs.value.find(
      (doc) =>
        doc.projectId === id &&
        doc.connectionId === profile.id &&
        doc.target === target &&
        doc.object &&
        doc.object.schema === object.schema &&
        doc.object.name === object.name &&
        doc.object.type === object.type,
    );
    if (existing) {
      selectTab(existing);
      return false;
    }
    const item = {
      id: nextId++,
      projectId: id,
      object,
      view: ['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(object.type)
        ? 'structure'
        : 'definition',
      details: { columns: [], definition: '', comment: null },
      loaded: new Set(),
      error: '',
    };
    bindWorksheet(item, profile);
    tabs.value.push(item);
    selectTab(item);
    return true;
  }

  function removeTabs(matches, level = 'document') {
    const old = tab.value;
    const currentGroup = group.value;
    tabs.value = tabs.value.filter((item) => !matches(item));
    if (!matches(old)) return;
    const others = tabs.value.filter(
      (item) => item.projectId === old.projectId,
    );
    const next =
      recent(others.filter((item) => sameConnection(item, old))) ??
      recent(others);
    if (next) return selectTab(next);
    if (level === 'project') {
      const last = recent(tabs.value);
      return selectTab(last || empty(visibleProjects.value[0]?.id));
    }
    const placeholder = empty(old.projectId);
    if (level === 'document' && currentGroup?.profile) {
      bindWorksheet(placeholder, currentGroup.profile);
      placeholder.groupKey = currentGroup.key;
    }
    selectTab(placeholder);
  }
  async function closeMatching(matches, level, name, key) {
    const docs = tabs.value.filter(matches);
    const placeholder =
      tab.value.empty && matches(tab.value) ? tab.value : null;
    if (docs.some((d) => d.execution || d.tests?.loading || d.compare?.loading))
      return notify('workspace.closingBusy');
    if (docs.some((d) => d.transactionActive)) {
      if (!(await confirmAction(t('editor.closeTransaction'), 'common.close')))
        return;
    } else if (docs.some((d) => d.sql?.trim())) {
      const msg =
        level === 'document'
          ? t('editor.closeConfirm')
          : t('workspace.closeMany', { name });
      if (!(await confirmAction(msg, 'common.close'))) return;
    }
    await Promise.all(docs.map(flush));
    if (docs.some((d) => d.saving)) return notify('workspace.saveFailed');
    if (docs.some((d) => d.execution || d.tests?.loading || d.compare?.loading))
      return notify('workspace.closingBusy');
    if (key) hidden.value.add(key);
    for (const doc of docs) if (typeof doc.sql === 'string') onClose?.(doc);
    removeTabs((doc) => docs.includes(doc) || doc === placeholder, level);
  }
  const fileChange = ref(0);
  async function manageFile(action, name, matches, request) {
    const doc = worksheets.value.find((item) => matches(item.filePath));
    const busy = () => doc?.execution || doc?.transactionActive;
    if (busy()) return notify('projects.fileBusy');
    if (doc) {
      await flush(doc);
      if (doc.saving || doc.saveFailed || !matches(doc.filePath))
        return notify('workspace.saveFailed');
    }
    const info = await request({ action: 'inspect' });
    if (!matches(info.filePath)) return notify('projects.filesUnavailable');
    const apply = async (title) => {
      if (busy() || doc?.saving) throw new Error();
      const result = await request({
        action,
        title,
        stamp: info.stamp,
        revision: doc?.revision,
      });
      if (doc && result.deleted) {
        onClose?.(doc);
        removeTabs((item) => item === doc);
      } else if (doc && result.fileName) {
        doc.fileName = result.fileName;
        doc.filePath = result.filePath;
        doc.customName = true;
      }
      fileChange.value++;
      return result;
    };
    if (action === 'delete') {
      if (
        await confirmAction(t('projects.fileDelete', { path: info.filePath }))
      )
        await apply();
      return;
    }
    const dot = name.lastIndexOf('.');
    const extension = dot > 0 ? name.slice(dot) : '';
    const initial = extension ? name.slice(0, dot) : name;
    await requestText(
      t('projects.fileRename', { name }),
      'workspace.rename',
      async (value) => {
        const input = value.trim();
        const title =
          extension && input.toLowerCase().endsWith(extension.toLowerCase())
            ? input.slice(0, -extension.length)
            : input;
        if (title === initial) return '';
        if (!validTitle(title)) return t('workspace.invalidTitle');
        try {
          await apply(title);
          return '';
        } catch (error) {
          return t(
            error.status === 409
              ? 'workspace.nameTaken'
              : 'workspace.renameFailed',
          );
        }
      },
      { initial, label: 'workspace.fileName' },
    );
  }
  function closeTab(item) {
    return closeMatching((doc) => doc === item, 'document');
  }
  function closeProject(item) {
    return closeMatching(
      (doc) => doc.projectId === item.id,
      'project',
      item.name,
      projectKey(item.id),
    );
  }
  function closeGroup(item) {
    return closeMatching(
      (doc) =>
        item.documents.includes(doc) || (doc.empty && group.value === item),
      'group',
      item.name,
      groupKey(projectId.value, item.orderId),
    );
  }
  function reopenProject(id) {
    if (hidden.value.has(projectKey(id))) selectProject(id);
  }
  function closeDetails(id) {
    removeTabs(
      (doc) =>
        (doc.object || doc.monitor || doc.compare || doc.tests) &&
        doc.connectionId === id,
    );
  }

  // Preserve drafts when a project or a membership is removed.
  watch(projects, (items) => {
    for (const doc of tabs.value) {
      if (!doc.projectId) continue;
      const entry = items.find((item) => item.id === doc.projectId);
      if (entry && doc.fromExplorer && !doc.connectionId) continue;
      if (!entry?.connectionIds.includes(doc.connectionId)) doc.projectId = '';
    }
    if (tab.value.empty && tab.value.projectId && !project.value)
      selectTab(empty());
  });
  watch(
    [
      () => JSON.stringify(saveWorksheets(worksheets.value)),
      () => tab.value.id,
    ],
    ([data]) => {
      const last = recent(worksheets.value);
      try {
        localStorage.setItem('sqldb-tabs', data);
        localStorage.setItem(
          'sqldb-current-tab',
          String(worksheets.value.indexOf(last)),
        );
      } catch {}
    },
    { immediate: true },
  );

  return {
    tabs,
    tab,
    projects,
    visibleProjects,
    closeGroup,
    closeProject,
    reopenProject,
    projectId,
    projectFor,
    groups,
    group,
    reorderDocuments,
    selectProject,
    selectGroup,
    selectTab,
    selectConnection,
    newTab,
    openFile,
    manageFile,
    fileChange,
    openMonitor,
    openTests,
    openComparison,
    openDetail,
    closeTab,
    renameTab,
    closeDetails,
  };
}
