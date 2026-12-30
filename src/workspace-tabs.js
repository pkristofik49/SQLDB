import { computed, ref, watch } from 'vue';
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
  connections,
  databases,
  notify,
  onSelect,
  onClose,
}) {
  let saved, index;
  try {
    saved = JSON.parse(localStorage.getItem('sqldb-tabs'));
    index = Number(localStorage.getItem('sqldb-current-tab'));
  } catch {}
  const tabs = ref(restoreWorksheets(saved, defaultSql));
  const tab = ref(tabs.value[index] ?? tabs.value[0]);
  let nextId = Math.max(...tabs.value.map((doc) => doc.id)) + 1;
  let visit = 1;
  tab.value.visit = visit;
  const projects = ref([]);
  const projectId = computed(() => tab.value.projectId);
  const project = computed(() =>
    projects.value.find((item) => item.id === projectId.value),
  );
  const worksheets = computed(() =>
    tabs.value.filter((doc) => typeof doc.sql === 'string'),
  );

  function projectFor(profile) {
    return project.value?.connectionIds.includes(profile.id)
      ? projectId.value
      : '';
  }
  function selectTab(item) {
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
      (doc) => !doc.connectionId && (!doc.sql.trim() || doc.sql === defaultSql),
    );
    if (!item) return !!newTab('', profile, id);
    bindWorksheet(item, profile);
    selectTab(item);
    return true;
  }

  // A changed target must never share a group with its previous worksheets.
  const groups = computed(() => {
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
    return [...result.values()];
  });
  const group = computed(() =>
    groups.value.find((item) => item.documents.includes(tab.value)),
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
    const last = recent(tabs.value.filter((doc) => doc.projectId === id));
    if (last) return selectTab(last);
    const entry = projects.value.find((item) => item.id === id);
    const first = entry?.connectionIds
      .map((key) => connections.value.find((p) => p.id === key))
      .find(Boolean);
    if (!id || first) return newTab('', first, id);
    selectTab({ ...createWorksheet(0, '', id), empty: true });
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
        connectedBy: profile.type === 'oracle' ? 'schemas' : 'users',
        grouped: profile.type !== 'sqlite',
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

  function removeTabs(matches) {
    const old = tab.value;
    tabs.value = tabs.value.filter((item) => !matches(item));
    if (!matches(old)) return;
    const others = tabs.value.filter(
      (item) => item.projectId === old.projectId,
    );
    const next =
      recent(others.filter((item) => sameConnection(item, old))) ??
      recent(others);
    if (next) return selectTab(next);
    // Closing a project's last window should not switch to a different project.
    const profile = connections.value.find(
      (p) => p.id === old.connectionId && connectionTarget(p) === old.target,
    );
    if (worksheets.value.length >= 20) selectTab(recent(worksheets.value));
    else if (profile) newTab('', profile, old.projectId);
    else selectProject(old.projectId);
  }
  function closeTab(item) {
    if (item.execution || item.tests?.loading) return;
    if (item.transactionActive) {
      if (!confirm(t('editor.closeTransaction'))) return;
    } else if (item.sql?.trim() && !confirm(t('editor.closeConfirm'))) return;
    if (typeof item.sql === 'string') onClose?.(item);
    removeTabs((doc) => doc === item);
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
      if (!entry?.connectionIds.includes(doc.connectionId)) doc.projectId = '';
    }
    if (tab.value.empty) selectProject(project.value?.id ?? '');
  });
  watch(
    () => [saveWorksheets(worksheets.value), tab.value.id],
    ([data]) => {
      const last = recent(worksheets.value);
      try {
        localStorage.setItem('sqldb-tabs', JSON.stringify(data));
        localStorage.setItem(
          'sqldb-current-tab',
          String(worksheets.value.indexOf(last)),
        );
      } catch {}
    },
  );

  return {
    tabs,
    tab,
    projects,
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
    openMonitor,
    openTests,
    openComparison,
    openDetail,
    closeTab,
    closeDetails,
  };
}
