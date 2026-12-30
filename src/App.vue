<script setup>
import { t, locale, theme, syntaxTheme, messageText } from './preferences';
import {
  ref,
  computed,
  watch,
  onMounted,
  onBeforeUnmount,
  nextTick,
} from 'vue';
import Icon from './components/AppIcon.vue';
import DatabaseIcon from './components/DatabaseIcon.vue';
import ConnectionModal from './components/ConnectionModal.vue';
import ConnectionTree from './components/ConnectionTree.vue';
import OtherSchemas from './components/OtherSchemas.vue';
import ProxyModal from './components/ProxyModal.vue';
import DatabaseGroupModal from './components/DatabaseGroupModal.vue';
import WorkspaceSplitter from './components/WorkspaceSplitter.vue';
import PaneToggle from './components/PaneToggle.vue';
import SidebarPanes from './components/SidebarPanes.vue';
import ProjectsPane from './components/ProjectsPane.vue';
import { useWorkspaceLayout } from './workspace-layout';
import {
  accountLogin,
  connectionTree,
  databaseAddress,
  databaseNames,
  liveConnectionIds,
} from './connection-tree';
import SqlEditor from './components/SqlEditor.vue';
import DataGrid from './components/DataGrid.vue';
import QueryActivity from './components/QueryActivity.vue';
import ObjectStructure from './components/ObjectStructure.vue';
import DefinitionSettings from './components/DefinitionSettings.vue';
import { useDefinitionSettings } from './definition-settings';
import TableObjects from './components/TableObjects.vue';
import { api } from './api';
import {
  connectionTarget,
  createWorksheet,
  bindWorksheet,
  worksheetConnection,
  restoreWorksheets,
  saveWorksheets,
} from './workspace';
import { tableQuery } from './utils';
import { highlightSql } from './sql-highlight';
import {
  buildObjectTree,
  objectKinds,
  createSchemaBrowser,
  schemaBrowserBusy,
} from './explorer';
import {
  omitOracleEditionClause,
  splitSqlStatements,
  statementAtCursor,
  statementsFromCursorLine,
} from './sql-statements';

const connections = ref([]),
  catalog = ref([]),
  folders = ref([]),
  active = ref(null),
  history = ref([]);
const {
  sidebarWidth,
  sidebarMin,
  sidebarMax,
  sidebarDefault,
  sidebarHeight,
  paneOrder,
  upperPane,
  sidebarUsable,
  connectionsCollapsed,
  explorerCollapsed,
  projectsCollapsed,
  upperPercent,
  upperMin,
  upperMax,
  connectionsHeight,
  editorPercent,
  editorMin,
  editorMax,
  editorHeight,
  usableHeight,
  queryArea,
  saveLayout,
} = useWorkspaceLayout();
const initializing = ref(true),
  connecting = ref(''),
  connectingDatabase = ref(''),
  error = ref(''),
  toast = ref('');
const modalOpen = ref(false),
  hierarchyMode = ref('connection'),
  editDatabase = ref(null),
  proxyDialog = ref(null),
  folderModalOpen = ref(false),
  editFolder = ref(null),
  newDatabaseGroupId = ref(null),
  movingDatabase = ref(false),
  editProfile = ref(null),
  runDialog = ref(null),
  runYes = ref(null),
  runNo = ref(null),
  runConnectionId = ref(''),
  passwordDialog = ref(null),
  password = ref(''),
  pendingConnection = ref(null),
  passwordError = ref(''),
  rememberPassword = ref(false);
const sidebarOpen = ref(window.innerWidth > 680),
  sideMode = ref('explorer'),
  objectSearch = ref('');
const sidebarSplit = computed(
  () =>
    sideMode.value === 'explorer' &&
    !connectionsCollapsed.value &&
    !explorerCollapsed.value,
);
const resultView = ref('results'),
  historySearch = ref(''),
  showHistory = ref(false),
  selectedObject = ref(null),
  objectDetails = ref(null),
  objectView = ref('structure');
const loadedObjectViews = ref(new Set()),
  objectLoadError = ref('');
const { definitionSettings, saveDefinitionSettings, optionsForDefinition } =
  useDefinitionSettings(active, selectedObject);
let objectRequest = 0;
const definitionText = computed(() => {
  const sql = objectDetails.value?.definition ?? '';
  return active.value?.type === 'oracle' &&
    definitionSettings.value?.omitEditionClause
    ? omitOracleEditionClause(sql)
    : sql;
});
const definitionHtml = computed(() =>
  highlightSql(
    definitionText.value || t('explorer.definitionUnavailable'),
    active.value?.type,
  ),
);
const editor = ref(null),
  rowLimit = ref(1000),
  installPrompt = ref(null),
  updateReady = ref(false),
  online = ref(navigator.onLine),
  helpDialog = ref(null);
let toastTimer,
  executionId = 0;

const defaultSql = `-- ${t('editor.welcomeComment')}
SELECT
    id,
    name,
    email,
    city,
    created_at
FROM customers
ORDER BY id;`;
let initialTabs;
try {
  initialTabs = JSON.parse(localStorage.getItem('sqldb-tabs'));
} catch {}
const tabs = ref(restoreWorksheets(initialTabs, defaultSql));
let restoredIndex = 0;
try {
  restoredIndex = Number(localStorage.getItem('sqldb-current-tab'));
} catch {}
const currentTabId = ref(tabs.value[restoredIndex]?.id ?? tabs.value[0].id);
let nextTabId = Math.max(...tabs.value.map((item) => item.id)) + 1;
const tab = computed(
  () =>
    tabs.value.find((item) => item.id === currentTabId.value) || tabs.value[0],
);
const databases = ref(new Map());
const idle = ref({
  objects: [],
  exploring: false,
  closedGroups: new Set(),
  closedSchemas: new Set(),
});
const activeState = computed(() => databases.value.get(active.value?.id));
const sessionId = computed(() => activeState.value?.sessionId ?? '');
const objects = computed(() => activeState.value?.objects ?? []);
const exploring = computed(
  () =>
    !!activeState.value?.exploring ||
    schemaBrowserBusy(activeState.value?.otherSchemas),
);
const closedGroups = computed({
  get: () => (activeState.value ?? idle.value).closedGroups,
  set: (value) => ((activeState.value ?? idle.value).closedGroups = value),
});
const closedSchemas = computed({
  get: () => (activeState.value ?? idle.value).closedSchemas,
  set: (value) => ((activeState.value ?? idle.value).closedSchemas = value),
});
const busy = computed(() => !!tab.value.execution);
const databaseBusy = computed(() => isConnectionBusy(active.value?.id));
const scriptProgress = computed(() => tab.value.execution?.progress);
const queryState = computed(() =>
  worksheetConnection(tab.value, databases.value),
);
const querySession = computed(() => queryState.value?.sessionId ?? '');
const queryProfile = computed(
  () =>
    queryState.value?.profile ??
    connections.value.find(
      (profile) =>
        profile.id === tab.value.connectionId &&
        connectionTarget(profile) === tab.value.target,
    ),
);
const runProfile = computed(() =>
  connections.value.find(
    (profile) =>
      profile.id === (tab.value.connectionId || runConnectionId.value) &&
      (!tab.value.connectionId ||
        connectionTarget(profile) === tab.value.target),
  ),
);
const queryBlocked = computed(() => {
  if (!querySession.value)
    return (
      initializing.value ||
      !!connecting.value ||
      (tab.value.connectionId ? !runProfile.value : !connections.value.length)
    );
  return isQueryBusy(tab.value.connectionId);
});
const databaseStates = computed(() => [...databases.value.values()]);
const connectionGroups = computed(() =>
  connectionTree(catalog.value, connections.value),
);
const activityConnection = computed(
  () => active.value?.id ?? tab.value.connectionId,
);
const pendingTabId = ref(null);
watch(
  () => [saveWorksheets(tabs.value), currentTabId.value],
  () => {
    try {
      localStorage.setItem(
        'sqldb-tabs',
        JSON.stringify(saveWorksheets(tabs.value)),
      );
      localStorage.setItem(
        'sqldb-current-tab',
        String(tabs.value.findIndex((item) => item.id === currentTabId.value)),
      );
    } catch {}
  },
  { deep: true },
);
function isQueryBusy(id) {
  const state = databases.value.get(id);
  return (
    isConnectionBusy(id) ||
    state?.exploring ||
    schemaBrowserBusy(state?.otherSchemas) ||
    connecting.value === id
  );
}
function isConnectionBusy(id) {
  return (
    databases.value.get(id)?.exporting ||
    tabs.value.some(
      (item) =>
        item.connectionId === id && item.execution && !item.execution.cancelled,
    )
  );
}
const groupNames = computed(() =>
  Object.fromEntries(
    Object.entries(objectKinds).map(([type, kind]) => [type, t(kind.labelKey)]),
  ),
);
const objectSubtitle = computed(() => {
  const object = selectedObject.value;
  if (!object) return t('editor.subtitle');
  const kind = groupNames.value[object.type] || object.type;
  return `${object.schema} / ${kind}`;
});
const objectIcon = (type) => objectKinds[type]?.icon || 'FileCode2';
const tree = computed(() =>
  buildObjectTree(objects.value, {
    databaseType: active.value?.type,
    search: objectSearch.value,
    locale: locale.value,
  }),
);
const filteredHistory = computed(() =>
  history.value.filter((item) =>
    `${item.sql} ${item.connectionName} ${item.error || ''}`
      .toLocaleLowerCase(locale.value)
      .includes(historySearch.value.toLocaleLowerCase(locale.value)),
  ),
);
const canReadObject = computed(() =>
  ['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(selectedObject.value?.type),
);
function notify(key, params = {}) {
  toast.value = { key, params };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = ''), 3500);
}
function toggleGroup(key) {
  const next = new Set(closedGroups.value);
  next.has(key) ? next.delete(key) : next.add(key);
  closedGroups.value = next;
}
function toggleSchema(key) {
  const next = new Set(closedSchemas.value);
  next.has(key) ? next.delete(key) : next.add(key);
  closedSchemas.value = next;
}
function newConnection(profile = null) {
  hierarchyMode.value = 'connection';
  editDatabase.value = null;
  editProfile.value = profile;
  modalOpen.value = true;
}
function hierarchyModal(mode, database = null, profile = null) {
  newDatabaseGroupId.value = null;
  if (!profile) sideMode.value = 'connections';
  sidebarOpen.value = true;
  hierarchyMode.value = mode;
  editDatabase.value = database;
  editProfile.value = profile;
  modalOpen.value = true;
}
function newDatabaseInGroup(groupId) {
  hierarchyModal('database');
  newDatabaseGroupId.value = groupId;
}
function openFolder(group = null) {
  sideMode.value = 'connections';
  sidebarOpen.value = true;
  editFolder.value = group;
  folderModalOpen.value = true;
}
async function folderSaved() {
  folderModalOpen.value = false;
  await reloadConnections();
  notify('groups.saved');
}
async function removeFolder(group) {
  if (!confirm(t('groups.removeConfirm', { name: group.name }))) return;
  try {
    await api(`/database-groups/${group.id}`, { method: 'DELETE' });
    await reloadConnections();
    notify('groups.removed');
  } catch (cause) {
    error.value = cause.message;
  }
}
async function moveDatabase({ database, groupId }) {
  movingDatabase.value = true;
  try {
    await api(`/databases/${database.id}/group`, {
      method: 'PATCH',
      body: { groupId: groupId || null },
    });
    await reloadConnections();
    notify('groups.moved');
  } catch (cause) {
    error.value = cause.message;
  } finally {
    movingDatabase.value = false;
  }
}
function isFamilyBusy(id) {
  return (
    isConnectionBusy(id) ||
    connections.value.some(
      (item) => item.parentUserId === id && isConnectionBusy(item.id),
    )
  );
}
async function reloadConnections(affectedIds = []) {
  [connections.value, catalog.value, folders.value] = await Promise.all([
    api('/connections'),
    api('/databases'),
    api('/database-groups'),
  ]);
  for (const id of affectedIds) invalidateConnection(id);
  for (const item of tabs.value) {
    const profile = connections.value.find(
      (entry) =>
        entry.id === item.connectionId &&
        connectionTarget(entry) === item.target,
    );
    if (profile) item.connectionName = profile.name;
  }
  if (affectedIds.includes(active.value?.id)) active.value = null;
}
async function hierarchySaved(result) {
  modalOpen.value = false;
  proxyDialog.value = null;
  await reloadConnections(result.affectedIds);
  const id =
    result.database?.id ||
    result.profile?.databaseId ||
    result.profiles?.[0]?.databaseId;
  await nextTick();
  if (id)
    document
      .querySelector(`[data-database-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  notify('connections.saved');
}
async function removeDatabase(database) {
  if (!confirm(t('hierarchy.removeConfirm', { name: database.name }))) return;
  try {
    const result = await api(`/databases/${database.id}`, { method: 'DELETE' });
    await reloadConnections(result.affectedIds);
    notify('connections.removed');
  } catch (cause) {
    error.value = cause.message;
  }
}
function clearObject() {
  selectedObject.value = null;
  objectRequest++;
}
function selectTab(id) {
  const item = tabs.value.find((entry) => entry.id === id);
  if (!item) return;
  currentTabId.value = id;
  clearObject();
  showHistory.value = false;
  const state = worksheetConnection(item, databases.value);
  active.value =
    state?.profile ??
    connections.value.find(
      (profile) =>
        profile.id === item.connectionId &&
        connectionTarget(profile) === item.target,
    ) ??
    null;
  error.value = state?.error ?? '';
  if (
    !connecting.value &&
    state?.sessionId &&
    !state.loaded &&
    !state.exploring &&
    !isConnectionBusy(item.connectionId)
  )
    refreshObjects(item.connectionId);
}
function selectConnection(profile, preferredId = null) {
  let item = tabs.value.find((entry) => entry.id === preferredId);
  if (preferredId !== null && !item) return false;
  if (
    item?.connectionId &&
    (item.connectionId !== profile.id ||
      item.target !== connectionTarget(profile))
  ) {
    notify('editor.connectionChanged');
    return false;
  }
  item ??= tabs.value.find(
    (entry) =>
      entry.id === currentTabId.value &&
      entry.connectionId === profile.id &&
      entry.target === connectionTarget(profile),
  );
  item ??= tabs.value.find(
    (entry) =>
      entry.connectionId === profile.id &&
      entry.target === connectionTarget(profile),
  );
  item ??= tabs.value.find(
    (entry) =>
      !entry.connectionId && (!entry.sql.trim() || entry.sql === defaultSql),
  );
  if (!item) return !!newTab('', profile);
  bindWorksheet(item, profile);
  selectTab(item.id);
  return true;
}
function invalidateConnection(id, expectedSession) {
  const state = databases.value.get(id);
  if (!state || (expectedSession && state.sessionId !== expectedSession))
    return;
  const closedSession = state.sessionId;
  state.sessionId = '';
  state.objects = [];
  state.loaded = false;
  for (const item of tabs.value) {
    if (
      item.connectionId === id &&
      item.execution?.sessionId === closedSession
    ) {
      item.execution.cancelled = true;
      item.execution = null;
    }
  }
  if (active.value?.id === id) clearObject();
}
async function saved(profile) {
  if (hierarchyMode.value !== 'connection') return hierarchySaved(profile);
  modalOpen.value = false;
  const affected = connections.value
    .filter(
      (item) => item.id === profile.id || item.parentUserId === profile.id,
    )
    .map((item) => item.id);
  await reloadConnections(affected);
  for (const item of tabs.value) {
    if (
      item.connectionId === profile.id &&
      item.target === connectionTarget(profile)
    ) {
      item.connectionName = profile.name;
    }
  }
  if (active.value?.id === profile.id) active.value = null;
  notify('connections.saved');
}
async function removeConnection(profile) {
  const key = connections.value.some((item) => item.parentUserId === profile.id)
    ? 'hierarchy.removeUserConfirm'
    : 'connections.removeConfirm';
  if (!confirm(t(key, { name: profile.name }))) return;
  try {
    const result = await api(`/connections/${profile.id}`, {
      method: 'DELETE',
    });
    await reloadConnections(result.affectedIds ?? [profile.id]);
    if (active.value?.id === profile.id) active.value = null;
    notify('connections.removed');
  } catch (e) {
    error.value = e.message;
  }
}
function toggleRunAnswer(event) {
  const other = event.target === runYes.value ? runNo.value : runYes.value;
  other.focus();
}
async function showDialog(dialog) {
  await nextTick();
  const restoreSelection = editor.value?.saveSelection();
  dialog.returnValue = '';
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        restoreSelection?.();
        resolve(dialog.returnValue);
      },
      { once: true },
    );
    dialog.showModal();
  });
}
function requestConnect(profile, options = {}) {
  if (!profile || connecting.value) return;
  profile =
    connections.value.find((entry) => entry.id === profile.id) ?? profile;
  const preferred = options.tabId ?? null;
  const item = tabs.value.find((entry) => entry.id === preferred);
  if (
    item?.connectionId &&
    (item.connectionId !== profile.id ||
      item.target !== connectionTarget(profile))
  ) {
    return notify('editor.connectionChanged');
  }
  const state = databases.value.get(profile.id);
  if (
    state?.sessionId &&
    connectionTarget(state.profile) === connectionTarget(profile)
  ) {
    const selected = selectConnection(profile, preferred);
    sideMode.value = 'explorer';
    return selected;
  }
  if (profile.type === 'sqlite' || profile.hasSavedPassword)
    return connect(profile, undefined, undefined, preferred);
  return promptPassword(profile, '', preferred);
}
async function promptPassword(profile, message = '', preferred = null) {
  pendingConnection.value = profile;
  pendingTabId.value = preferred;
  password.value = '';
  passwordError.value = message;
  rememberPassword.value = !!profile.hasSavedPassword;
  try {
    const result = await showDialog(passwordDialog.value);
    if (result === 'batch')
      return { password: password.value, savePassword: rememberPassword.value };
    return result === 'connected';
  } finally {
    password.value = '';
    pendingConnection.value = null;
    pendingTabId.value = null;
  }
}
async function openSession(profile, body = {}) {
  const data = await api(`/connections/${profile.id}/connect`, {
    method: 'POST',
    body,
  });
  databases.value.set(profile.id, {
    profile: data.profile,
    sessionId: data.sessionId,
    objects: [],
    loaded: false,
    exploring: false,
    error: '',
    closedGroups: new Set(),
    closedSchemas: new Set(),
    otherSchemas: createSchemaBrowser(),
  });
  connections.value = connections.value.map((item) =>
    item.id === profile.id
      ? data.profile
      : item.credentialId && item.credentialId === data.profile.credentialId
        ? { ...item, hasSavedPassword: data.profile.hasSavedPassword }
        : item,
  );
  return data.profile;
}
async function connect(
  profile,
  secret,
  remember,
  preferred = pendingTabId.value,
) {
  connecting.value = profile.id;
  error.value = '';
  try {
    const body = {};
    if (secret !== undefined) body.password = secret;
    if (remember !== undefined) body.savePassword = remember;
    const opened = await openSession(profile, body);
    const selected = selectConnection(opened, preferred);
    sideMode.value = 'explorer';
    password.value = '';
    await refreshObjects(profile.id);
    if (passwordDialog.value?.open)
      passwordDialog.value.close(selected ? 'connected' : '');
    notify('connections.connectedTo', { name: profile.name });
    return selected;
  } catch (e) {
    if (pendingConnection.value) passwordError.value = e.message;
    else if (profile.type !== 'sqlite' && secret === undefined)
      return promptPassword(profile, e.message, preferred);
    else error.value = e.message;
  } finally {
    connecting.value = '';
  }
}
async function connectDatabase(database) {
  if (connecting.value || connectingDatabase.value || !database.users.length)
    return;
  const total = database.users.reduce(
    (count, user) => count + 1 + user.proxies.length,
    0,
  );
  connectingDatabase.value = database.id;
  let failure;
  try {
    // Keep the worksheet in place and load each catalog only when selected.
    users: for (const user of database.users) {
      let credentials;
      if (user.type !== 'sqlite' && !user.hasSavedPassword) {
        credentials = await promptPassword(user);
        if (!credentials) break;
      }
      for (const account of [user, ...user.proxies]) {
        if (databases.value.get(account.id)?.sessionId) continue;
        connecting.value = account.id;
        try {
          const opened = await openSession(account, credentials);
          if (credentials)
            credentials = opened.hasSavedPassword
              ? undefined
              : { password: credentials.password };
        } catch (cause) {
          const message = messageText(cause.message);
          failure ??= { account: account.name, error: message };
          if (message === t('error.connectionLimit')) break users;
          // Avoid repeating a rejected Oracle password for every proxy.
          if (/ORA-(01017|28000)\b/.test(message)) break;
        } finally {
          connecting.value = '';
        }
      }
    }
  } finally {
    connectingDatabase.value = '';
  }
  const ids = liveConnectionIds(database, databases.value);
  if (ids.includes(tab.value.connectionId) && querySession.value)
    selectTab(tab.value.id);
  notify(failure ? 'hierarchy.connectFailure' : 'hierarchy.connectSummary', {
    name: database.name,
    count: ids.length,
    total,
    ...failure,
  });
}
async function closeSession(id) {
  const session = databases.value.get(id)?.sessionId;
  if (!session) return;
  invalidateConnection(id, session);
  if (active.value?.id === id) active.value = null;
  await api(`/sessions/${session}`, { method: 'DELETE' });
}
async function disconnect(id = active.value?.id) {
  await closeSession(id).catch(() => {});
  notify('connections.closed');
}
async function disconnectDatabase(database) {
  const ids = liveConnectionIds(database, databases.value);
  if (!ids.length) return;
  const results = await Promise.allSettled(ids.map(closeSession));
  const failed = results.filter((result) => result.status === 'rejected');
  notify(failed.length ? 'hierarchy.disconnectFailed' : 'hierarchy.closed', {
    name: database.name,
    count: failed.length || ids.length,
  });
}
async function refreshObjects(id = active.value?.id) {
  if (typeof id !== 'string') id = active.value?.id;
  const state = databases.value.get(id),
    session = state?.sessionId;
  if (
    !session ||
    state.exploring ||
    schemaBrowserBusy(state.otherSchemas) ||
    isConnectionBusy(id)
  )
    return;
  state.exploring = true;
  state.otherSchemas = createSchemaBrowser();
  try {
    const previousGroups = new Set(
      buildObjectTree(state.objects, {
        databaseType: state.profile.type,
      }).flatMap((schema) =>
        schema.groups.map((group) => `${schema.name}:${group.type}`),
      ),
    );
    const catalog = await api(`/sessions/${session}/objects`);
    if (databases.value.get(id) !== state || state.sessionId !== session)
      return;
    state.objects = catalog;
    state.loaded = true;
    state.error = '';
    if (state.profile.type === 'oracle') {
      const collapsed = new Set(state.closedGroups);
      for (const schema of buildObjectTree(catalog, {
        databaseType: 'oracle',
      }))
        for (const group of schema.groups) {
          const key = `${schema.name}:${group.type}`;
          if (!previousGroups.has(key)) collapsed.add(key);
        }
      state.closedGroups = collapsed;
    }
  } catch (e) {
    handleError(e, id, session);
  } finally {
    state.exploring = false;
  }
}
function handleError(e, id = active.value?.id, session) {
  const state = databases.value.get(id);
  if (session && state?.sessionId !== session) return;
  if (state) state.error = e.message;
  if (!id || active.value?.id === id) error.value = e.message;
  if (e.status === 410) invalidateConnection(id, session);
}
function activityClosed(id) {
  const state = databaseStates.value.find((entry) => entry.sessionId === id);
  if (state) invalidateConnection(state.profile.id, id);
}
function schemaError(error, session) {
  const state = databaseStates.value.find(
    (entry) => entry.sessionId === session,
  );
  if (state) handleError(error, state.profile.id, session);
}
function newTab(sql = '', profile = active.value ?? queryProfile.value) {
  if (tabs.value.length >= 20) return notify('editor.maxTabs');
  const id = nextTabId++;
  const item = createWorksheet(id, sql);
  if (profile) bindWorksheet(item, profile);
  tabs.value.push(item);
  selectTab(id);
  nextTick(() => editor.value?.focus());
  return item;
}
function closeTab(id) {
  const index = tabs.value.findIndex((entry) => entry.id === id);
  const item = tabs.value[index];
  if (!item || item.execution) return;
  if (item.sql.trim() && !confirm(t('editor.closeConfirm'))) return;
  if (tabs.value.length === 1) {
    updateSql('');
    item.result = null;
    item.error = '';
    return;
  }
  tabs.value.splice(index, 1);
  if (currentTabId.value === id)
    selectTab(tabs.value[Math.max(0, index - 1)].id);
}
function assignCurrentTab(id) {
  if (tab.value.connectionId) return;
  const profile = connections.value.find((entry) => entry.id === id);
  if (profile) requestConnect(profile, { tabId: tab.value.id });
}
function reconnectWorksheet() {
  const profile = connections.value.find(
    (entry) =>
      entry.id === tab.value.connectionId &&
      connectionTarget(entry) === tab.value.target,
  );
  if (!profile) return notify('editor.connectionChanged');
  requestConnect(profile, { tabId: tab.value.id });
}

async function refreshHistory() {
  try {
    history.value = await api('/history');
  } catch (e) {
    handleError(e);
  }
}
function updateSql(sql) {
  tab.value.sql = sql;
  tab.value.marks = {};
  tab.value.batchCursor = null;
}
async function run(mode = 'selection') {
  if (queryBlocked.value) {
    if (!querySession.value && !connecting.value)
      notify(
        tab.value.connectionId
          ? 'editor.connectionChanged'
          : 'editor.connectFirst',
      );
    return;
  }
  const target = tab.value,
    source = target.sql,
    cursor = editor.value?.getCursor() ?? 0,
    selection = mode === 'selection' && editor.value?.getSelection();
  const sql = selection || source;
  if (!sql.trim()) return notify('editor.noStatements');
  if (!querySession.value) {
    runConnectionId.value = '';
    const answer = await showDialog(runDialog.value);
    if (answer !== 'yes' || target !== tab.value || !runProfile.value) return;
    const profile = runProfile.value;
    const connected = await requestConnect(profile, { tabId: target.id });
    if (
      !connected ||
      target !== tab.value ||
      target.sql !== source ||
      target.connectionId !== profile.id ||
      target.target !== connectionTarget(profile)
    )
      return;
  }
  const dialect = target.databaseType;
  if (mode === 'script')
    return executeStatements(
      statementsFromCursorLine(source, cursor, dialect),
      true,
    );
  if (mode === 'current') {
    const statement = statementAtCursor(source, cursor, dialect);
    return executeStatements(statement ? [statement] : []);
  }
  const skipped = selection
    ? source.slice(0, cursor).split('\n').length - 1
    : 0;
  const [first] = splitSqlStatements(sql, dialect);
  return executeStatements([{ sql, line: skipped + (first?.line ?? 1) }]);
}
const runCurrent = () => run('current');
const runScript = () => run('script');
async function executeStatements(statements, isScript = false) {
  if (!querySession.value || queryBlocked.value) return;
  if (!statements.length) return notify('editor.noStatements');
  const target = tab.value,
    state = queryState.value;
  const execution = {
    id: ++executionId,
    sessionId: state.sessionId,
    cancelled: false,
    progress: isScript ? { current: 1, total: statements.length } : null,
  };
  target.execution = execution;
  const current = () =>
    target.execution?.id === execution.id &&
    !execution.cancelled &&
    state.sessionId === execution.sessionId &&
    databases.value.get(target.connectionId) === state;
  const limit = rowLimit.value;
  let lastSuccess = null,
    failures = 0;
  for (const { line } of statements) delete target.marks[line];
  if (isScript) target.batchCursor = null;
  target.result = null;
  error.value = '';
  resultView.value = 'results';
  clearObject();
  try {
    for (let index = 0; index < statements.length; index++) {
      if (!current()) return;
      target.error = '';
      if (isScript)
        target.execution.progress = {
          current: index + 1,
          total: statements.length,
        };
      const { sql, line, caret } = statements[index];
      let result;
      try {
        result = await api(`/sessions/${execution.sessionId}/query`, {
          method: 'POST',
          body: { sql, limit },
        });
      } catch (e) {
        if (!current()) return;
        target.marks[line] = { error: e.message };
        target.error = e.message;
        failures++;
        if (isScript && !target.stopOnError && e.status === 400) continue;
        if (isScript) notify('editor.scriptStopped', execution.progress);
        if (e.status === 410) {
          if (isScript) target.batchCursor = lastSuccess;
          invalidateConnection(target.connectionId, execution.sessionId);
        }
        return;
      }
      if (!current()) return;
      // When statements share a line, keep any error visible.
      target.marks[line] ??= {};
      lastSuccess = caret;
      target.result = { ...result, sessionId: execution.sessionId };
      if (result.log)
        history.value = [
          result.log,
          ...history.value.filter((item) => item.id !== result.log.id),
        ].slice(0, 500);
    }
    if (isScript) {
      const key = failures ? 'editor.scriptErrors' : 'editor.scriptCompleted';
      notify(key, { count: statements.length, failures });
    }
  } finally {
    if (target.execution?.id === execution.id) {
      target.execution = null;
      if (isScript && lastSuccess !== null) target.batchCursor = lastSuccess;
    }
    await refreshHistory();
  }
}
async function cancelQuery() {
  const id = tab.value.connectionId;
  await disconnect(id);
  notify('editor.cancelled');
}

async function loadExportRows(result) {
  const id = result.log?.connectionId;
  const state = databases.value.get(id);
  const session = result.sessionId;
  if (!session || state?.sessionId !== session)
    throw new Error(t('export.connectionClosed'));
  if (isConnectionBusy(id) || state.exploring) throw new Error(t('error.busy'));
  state.exporting = true;
  try {
    const data = await api(`/sessions/${session}/export`, {
      method: 'POST',
      body: { sql: result.log.sql },
    });
    if (state.sessionId !== session || databases.value.get(id) !== state)
      throw new Error(t('export.connectionClosed'));
    return data;
  } catch (error) {
    if (error.status === 410) invalidateConnection(id, session);
    throw error;
  } finally {
    state.exporting = false;
    await refreshHistory();
  }
}

async function openObject(object) {
  if (databaseBusy.value || exploring.value || connecting.value) return;
  selectedObject.value = object;
  objectDetails.value = { columns: [], definition: '', comment: null };
  loadedObjectViews.value = new Set();
  objectLoadError.value = '';
  showHistory.value = false;
  await loadObjectView(
    ['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(object.type)
      ? 'structure'
      : 'definition',
  );
}
async function loadObjectView(view) {
  if (
    !selectedObject.value ||
    !sessionId.value ||
    databaseBusy.value ||
    exploring.value ||
    connecting.value
  )
    return;
  objectView.value = view;
  objectLoadError.value = '';
  error.value = '';
  if (loadedObjectViews.value.has(view)) return;
  const object = selectedObject.value,
    session = sessionId.value,
    request = ++objectRequest;
  const state = activeState.value;
  state.exploring = true;
  const current = () =>
    selectedObject.value === object &&
    sessionId.value === session &&
    objectRequest === request;
  try {
    const data = await api(`/sessions/${session}/details`, {
      method: 'POST',
      body: {
        ...object,
        view,
        ...(view === 'definition'
          ? {
              definitionOptions: optionsForDefinition(
                state.profile.type,
                object.type,
                objectDetails.value.pendingOptions,
              ),
            }
          : {}),
      },
    });
    if (current()) {
      if (view === 'definition' && objectDetails.value.pendingOptions) {
        saveDefinitionSettings(objectDetails.value.pendingOptions);
        delete objectDetails.value.pendingOptions;
      }
      objectDetails.value = { ...objectDetails.value, ...data };
      loadedObjectViews.value = new Set([...loadedObjectViews.value, view]);
    }
  } catch (e) {
    if (current()) {
      objectLoadError.value = e.message;
      if (e.status === 410) handleError(e, state.profile.id, session);
    }
  } finally {
    state.exploring = false;
  }
}
async function regenerateDefinition(options) {
  if (
    !selectedObject.value ||
    exploring.value ||
    databaseBusy.value ||
    connecting.value
  )
    return;
  // Keep failed choices available for retry only on this object.
  objectDetails.value.pendingOptions = options;
  const views = new Set(loadedObjectViews.value);
  views.delete('definition');
  loadedObjectViews.value = views;
  await loadObjectView('definition');
}
async function previewObject(object = selectedObject.value) {
  if (
    !object ||
    !['TABLE', 'VIEW', 'MATERIALIZED VIEW'].includes(object.type) ||
    databaseBusy.value ||
    exploring.value
  )
    return;
  if (!newTab(tableQuery(object), active.value)) return;
  await nextTick();
  if (querySession.value) await run('all');
}
function reuseHistory(item) {
  const profile = connections.value.find(
    (entry) => entry.id === item.connectionId,
  );
  if (!profile) return notify('editor.connectionMissing');
  newTab(item.sql, profile);
}
async function clearHistory() {
  if (!confirm(t('history.clearConfirm'))) return;
  try {
    await api('/history', { method: 'DELETE' });
    history.value = [];
    notify('history.cleared');
  } catch (e) {
    handleError(e);
  }
}
async function copyDefinition() {
  try {
    await navigator.clipboard.writeText(definitionText.value);
    notify('explorer.copied');
  } catch {
    notify('explorer.copyUnavailable');
  }
}
function installEvent(e) {
  e.preventDefault();
  installPrompt.value = e;
}
async function install() {
  if (installPrompt.value) {
    await installPrompt.value.prompt();
    installPrompt.value = null;
  } else helpDialog.value.showModal();
}
function connectivity() {
  online.value = navigator.onLine;
}
function updateEvent() {
  updateReady.value = true;
}
function globalKey(e) {
  if (
    e.defaultPrevented ||
    e.isComposing ||
    (['INPUT', 'TEXTAREA', 'SELECT'].includes(
      document.activeElement?.tagName,
    ) &&
      !document.activeElement?.closest('.stop-on-error')) ||
    document.activeElement?.isContentEditable ||
    document.querySelector('dialog[open]')
  )
    return;
  const action =
    (e.ctrlKey || e.metaKey) && e.key === 'Enter'
      ? run
      : !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key === 'F8'
        ? runCurrent
        : !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key === 'F9'
          ? runScript
          : null;
  if (action && !selectedObject.value && !showHistory.value) {
    e.preventDefault();
    if (!e.repeat) action();
  }
}
function closeAllConnections(event) {
  if (event?.persisted) return;
  for (const state of databases.value.values()) {
    if (!state.sessionId) continue;
    fetch(`/api/sessions/${state.sessionId}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      keepalive: true,
    }).catch(() => {});
  }
}
onMounted(async () => {
  window.addEventListener('pagehide', closeAllConnections);
  window.addEventListener('beforeinstallprompt', installEvent);
  window.addEventListener('online', connectivity);
  window.addEventListener('offline', connectivity);
  window.addEventListener('sqldb-update', updateEvent);
  window.addEventListener('keydown', globalKey);
  try {
    [connections.value, history.value, catalog.value, folders.value] =
      await Promise.all([
        api('/connections'),
        api('/history'),
        api('/databases'),
        api('/database-groups'),
      ]);
    const restored = tab.value;
    const demo = connections.value.find(
      (profile) => profile.id === 'demo-sqlite',
    );
    selectTab(restored.id);
    if (
      demo &&
      ((restored.connectionId === demo.id &&
        restored.target === connectionTarget(demo)) ||
        (!restored.connectionId &&
          (!restored.sql.trim() || restored.sql === defaultSql)))
    ) {
      await connect(demo, undefined, undefined, restored.id);
      if (querySession.value && tab.value.sql === defaultSql) await run();
    }
  } catch (e) {
    handleError(e);
  } finally {
    initializing.value = false;
  }
});
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', closeAllConnections);
  closeAllConnections();
  clearTimeout(toastTimer);
  window.removeEventListener('beforeinstallprompt', installEvent);
  window.removeEventListener('online', connectivity);
  window.removeEventListener('offline', connectivity);
  window.removeEventListener('sqldb-update', updateEvent);
  window.removeEventListener('keydown', globalKey);
});
</script>

<template>
  <div class="app-shell">
    <nav
      class="activity-bar"
      :aria-label="t('nav.main')"
    >
      <a
        class="brand-symbol"
        href="/"
        :aria-label="t('nav.home')"
        ><Icon
          name="Database"
          :size="24"
      /></a>
      <div class="activity-main">
        <button
          :class="[
            'activity-button',
            { active: sideMode === 'explorer' && !showHistory },
          ]"
          :title="t('nav.explorer')"
          :aria-label="t('nav.explorer')"
          @click="
            sideMode = 'explorer';
            sidebarOpen = true;
            showHistory = false;
          "
        >
          <Icon
            name="Layers"
            :size="21"
          /></button
        ><button
          :class="[
            'activity-button',
            { active: sideMode === 'connections' && !showHistory },
          ]"
          :title="t('nav.connections')"
          :aria-label="t('nav.manageConnections')"
          @click="
            sideMode = 'connections';
            sidebarOpen = true;
            showHistory = false;
          "
        >
          <Icon
            name="Plug"
            :size="21"
          /></button
        ><button
          :class="['activity-button', { active: showHistory }]"
          :title="t('nav.history')"
          :aria-label="t('nav.history')"
          @click="showHistory = !showHistory"
        >
          <Icon
            name="History"
            :size="21"
          />
        </button>
      </div>
      <div class="activity-bottom">
        <button
          class="activity-button"
          :title="t('nav.install')"
          :aria-label="t('nav.install')"
          @click="install"
        >
          <Icon
            name="ArrowDownToLine"
            :size="20"
          /><span
            v-if="installPrompt"
            class="notification-dot"
          ></span></button
        ><button
          class="activity-button"
          :title="t('nav.help')"
          :aria-label="t('nav.help')"
          @click="helpDialog.showModal()"
        >
          <Icon
            name="BookOpen"
            :size="20"
          />
        </button>
        <div
          class="user-avatar"
          :title="t('nav.localWorkspace')"
        >
          L<span></span>
        </div>
      </div>
    </nav>

    <aside
      v-show="sidebarOpen"
      class="sidebar"
      :style="{ width: sidebarWidth + 'px' }"
    >
      <header class="sidebar-brand">
        <span>SQL<span>DB</span><sup>WORKSPACE</sup></span
        ><button
          class="icon-button"
          :title="t('nav.hideSidebar')"
          :aria-label="t('nav.hideSidebar')"
          @click="sidebarOpen = false"
        >
          <Icon
            name="PanelLeftClose"
            :size="17"
          />
        </button>
      </header>
      <SidebarPanes
        v-model="paneOrder"
        :managing="sideMode === 'connections'"
        :split-after="sidebarSplit ? upperPane : undefined"
        @height="sidebarHeight = $event"
      >
        <template #connections>
          <section
            class="connections-pane"
            :class="{
              collapsed: sideMode === 'explorer' && connectionsCollapsed,
              managing: sideMode === 'connections',
            }"
            :style="
              sidebarSplit
                ? { height: connectionsHeight + 'px', flex: '0 0 auto' }
                : null
            "
          >
            <div
              class="sidebar-section-heading"
              :tabindex="sideMode === 'explorer' ? 0 : undefined"
              :title="
                sideMode === 'explorer' ? t('layout.movePane') : undefined
              "
            >
              <span>{{ t('connections.heading') }}</span><span
                class="small-count"
                >{{ connections.length }}</span
              ><button
                class="icon-button"
                :title="t('connections.new')"
                :aria-label="t('connections.new')"
                :disabled="!!connecting"
                @click="newConnection()"
              >
                <Icon
                  name="Plus"
                  :size="16"
                />
              </button>
              <PaneToggle
                v-if="sideMode === 'explorer'"
                v-model="connectionsCollapsed"
                :expand-label="t('layout.expandConnections')"
                :collapse-label="t('layout.collapseConnections')"
              />
            </div>
            <div class="connection-create-actions">
              <button
                class="button secondary new-database-button"
                :disabled="!!connecting"
                @click="hierarchyModal('database')"
              >
                <Icon
                  name="Plus"
                  :size="14"
                />{{ t('hierarchy.databaseNew') }}
              </button>
              <button
                class="button secondary"
                @click="openFolder()"
              >
                <Icon
                  name="FolderOpen"
                  :size="14"
                />{{ t('groups.new') }}
              </button>
            </div>
            <ConnectionTree
              :groups="connectionGroups"
              :folders="folders"
              :moving="movingDatabase"
              :states="databases"
              :active-id="active?.id"
              :connecting="connecting"
              :connecting-database="connectingDatabase"
              :manage="sideMode === 'connections'"
              :busy="isFamilyBusy"
              @connect="requestConnect"
              @connect-database="connectDatabase"
              @disconnect="disconnect"
              @disconnect-database="disconnectDatabase"
              @edit-database="(item) => hierarchyModal('database', null, item)"
              @add-user="(item) => hierarchyModal('user', item)"
              @edit-user="
                ({ database, user }) => hierarchyModal('user', database, user)
              "
              @remove-database="removeDatabase"
              @remove-user="removeConnection"
              @open-proxy="(item) => (proxyDialog = item)"
              @edit-folder="openFolder"
              @remove-folder="removeFolder"
              @add-database="newDatabaseInGroup"
              @move-database="moveDatabase"
            />
            <button
              class="add-connection"
              :disabled="!!connecting"
              @click="newConnection()"
            >
              <Icon
                name="Plus"
                :size="15"
              />{{ t('hierarchy.quickConnection') }}<span>↗</span>
            </button>
          </section>
        </template>
        <template #splitter>
          <WorkspaceSplitter
            v-model="upperPercent"
            class="connections-splitter"
            orientation="horizontal"
            :label="t('layout.connectionsResize')"
            unit="%"
            :step="2"
            :min="upperMin"
            :max="upperMax"
            :reset-value="50"
            :pixels-per-unit="sidebarUsable / 100"
            @change="saveLayout"
          />
        </template>
        <template #explorer>
          <section
            class="explorer-pane"
            :class="{ collapsed: explorerCollapsed }"
          >
            <div
              class="sidebar-section-heading explorer-heading"
              tabindex="0"
              :title="t('layout.movePane')"
            >
              <span>{{ t('explorer.heading') }}</span><button
                class="icon-button"
                :title="t('explorer.refresh')"
                :aria-label="t('explorer.refresh')"
                :disabled="!sessionId || exploring || databaseBusy"
                @click="refreshObjects"
              >
                <Icon
                  name="RefreshCw"
                  :size="14"
                  :class="{ spinning: exploring }"
                />
              </button>
              <PaneToggle
                v-model="explorerCollapsed"
                :expand-label="t('layout.expandExplorer')"
                :collapse-label="t('layout.collapseExplorer')"
              />
            </div>
            <label class="explorer-search"
              ><Icon
                name="Search"
                :size="14"
              /><input
                v-model="objectSearch"
                :placeholder="t('explorer.searchPlaceholder')"
                :aria-label="t('explorer.search')"
              /><kbd>⌕</kbd></label
            >
            <div class="database-tree">
              <template v-if="sessionId"
                ><div
                  v-for="schema in tree"
                  :key="schema.name"
                  class="schema-group"
                >
                  <button
                    class="schema-heading"
                    :aria-expanded="!closedSchemas.has(schema.name)"
                    @click="toggleSchema(schema.name)"
                  >
                    <Icon
                      :name="
                        closedSchemas.has(schema.name)
                          ? 'ChevronRight'
                          : 'ChevronDown'
                      "
                      :size="13"
                    /><Icon
                      name="Database"
                      :size="14"
                    /><strong>{{ schema.name }}</strong
                    ><span>{{ t('explorer.schema') }}</span>
                  </button>
                  <div v-if="!closedSchemas.has(schema.name)">
                    <div
                      v-for="group in schema.groups"
                      :key="group.type"
                      class="object-group"
                    >
                      <button
                        class="object-group-heading"
                        :aria-expanded="
                          !closedGroups.has(`${schema.name}:${group.type}`)
                        "
                        @click="toggleGroup(`${schema.name}:${group.type}`)"
                      >
                        <Icon
                          :name="
                            closedGroups.has(`${schema.name}:${group.type}`)
                              ? 'ChevronRight'
                              : 'ChevronDown'
                          "
                          :size="12"
                        /><Icon
                          :name="objectIcon(group.type)"
                          :size="14"
                        /><span>{{ groupNames[group.type] || group.type }}</span
                        ><small>{{ group.items.length }}</small>
                      </button>
                      <div
                        v-if="!closedGroups.has(`${schema.name}:${group.type}`)"
                        class="object-items"
                      >
                        <button
                          v-for="object in group.items"
                          :key="object.name"
                          :class="[
                            'object-item',
                            {
                              selected:
                                selectedObject?.schema === object.schema &&
                                selectedObject?.name === object.name &&
                                selectedObject?.type === object.type,
                            },
                          ]"
                          :title="`${object.schema}.${object.name}`"
                          :disabled="databaseBusy || exploring || !!connecting"
                          @click="openObject(object)"
                        >
                          <Icon
                            :name="objectIcon(object.type)"
                            :size="13"
                          /><span>{{ object.name }}</span
                          ><Icon
                            name="ChevronRight"
                            :size="11"
                            class="object-arrow"
                          />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <div
                  v-if="!tree.length && !exploring"
                  class="sidebar-empty"
                >
                  {{
                    objectSearch
                      ? t('explorer.noMatches')
                      : t('explorer.noObjects')
                  }}
                </div>
                <OtherSchemas
                  v-if="active?.type !== 'sqlite' && activeState?.otherSchemas"
                  :key="sessionId"
                  :cache="activeState.otherSchemas"
                  :session-id="sessionId"
                  :database-type="active.type"
                  :search="objectSearch"
                  :selected="selectedObject"
                  :disabled="databaseBusy || exploring || !!connecting"
                  @select="openObject"
                  @error="schemaError"
                />
              </template>
              <div
                v-else
                class="sidebar-empty"
              >
                <Icon
                  name="Unplug"
                  :size="24"
                />
                <p>{{ t('explorer.connectHint') }}</p>
              </div>
            </div>
          </section>
        </template>
        <template #guide>
          <div class="connection-guide">
            <Icon
              name="Plug"
              :size="25"
            />
            <h3>
              {{ t('connections.all') }}<br />{{
                t('connections.oneWorkspace')
              }}
            </h3>
            <p>{{ t('connections.guide') }}</p>
            <span
              ><Icon
                name="KeyRound"
                :size="13"
              />
              {{ t('connections.memoryOnly') }}</span
            >
          </div>
        </template>
        <template #projects>
          <ProjectsPane
            v-model="projectsCollapsed"
            :groups="connectionGroups"
            :connecting="!!connecting"
            :active-id="active?.id"
            @connect="requestConnect"
            @notify="notify"
          />
        </template>
      </SidebarPanes>
      <div class="sidebar-bottom">
        <span class="local-dot"></span><span>{{ t('nav.localWorkspace') }}</span
        ><span class="version">v1.0</span>
      </div>
      <WorkspaceSplitter
        v-model="sidebarWidth"
        class="sidebar-splitter"
        orientation="vertical"
        :label="t('layout.sidebarResize')"
        :min="sidebarMin"
        :max="sidebarMax"
        :reset-value="sidebarDefault"
        @change="saveLayout"
      />
    </aside>

    <main class="main-workspace">
      <header class="topbar">
        <div class="breadcrumbs">
          <button
            v-if="!sidebarOpen"
            class="icon-button"
            :aria-label="t('nav.showSidebar')"
            @click="sidebarOpen = true"
          >
            <Icon
              name="PanelLeftOpen"
              :size="17"
            /></button
          ><Icon
            name="FolderOpen"
            :size="15"
          /><span>{{ t('nav.workspace') }}</span
          ><span class="breadcrumb-slash">/</span
          ><strong>{{
            showHistory
              ? t('nav.history')
              : selectedObject
                ? selectedObject.name
                : t('editor.title')
          }}</strong>
        </div>
        <div class="topbar-right">
          <div class="preference-controls">
            <label class="language-control"
              ><Icon
                name="Languages"
                :size="14"
              /><select
                v-model="locale"
                :aria-label="t('settings.language')"
              >
                <option value="cs">{{ t('settings.czechName') }}</option>
                <option value="en">{{ t('settings.englishName') }}</option>
              </select>
            </label>
            <label
              class="syntax-control"
              :title="t('settings.syntax')"
            >
              <Icon
                name="Palette"
                :size="16"
              />
              <select
                v-model="syntaxTheme"
                :aria-label="t('settings.syntax')"
              >
                <option value="auto">{{ t('settings.syntaxAuto') }}</option>
                <option value="light">{{ t('settings.syntaxLight') }}</option>
                <option value="dark">{{ t('settings.syntaxDark') }}</option>
                <option value="navigator">
                  {{ t('settings.syntaxNavigator') }}
                </option>
              </select>
            </label>
            <button
              class="icon-button theme-toggle"
              :aria-label="
                t(theme === 'dark' ? 'settings.light' : 'settings.dark')
              "
              :title="t(theme === 'dark' ? 'settings.light' : 'settings.dark')"
              :aria-pressed="theme === 'light'"
              @click="theme = theme === 'dark' ? 'light' : 'dark'"
            >
              <Icon
                :name="theme === 'dark' ? 'Sun' : 'Moon'"
                :size="17"
              />
            </button>
          </div>
          <span
            v-if="!online"
            class="offline-tag"
            ><Icon
              name="WifiOff"
              :size="13"
            />{{ t('common.offline') }}</span
          ><button
            class="button subtle compact install-button"
            @click="install"
          >
            <Icon
              name="ArrowDownToLine"
              :size="14"
            />{{ t('nav.install') }}</button
          ><span class="topbar-divider"></span
          ><span class="workspace-label"
            ><span class="live-dot"></span>{{ t('nav.personal') }}</span
          >
        </div>
      </header>
      <div
        v-if="updateReady"
        class="update-banner"
      >
        <span>{{ t('status.update') }}</span><button
          class="icon-button"
          :aria-label="t('status.closeNotice')"
          @click="updateReady = false"
        >
          <Icon
            name="X"
            :size="14"
          />
        </button>
      </div>
      <div
        v-if="!online"
        class="offline-banner"
      >
        <Icon
          name="WifiOff"
          :size="16"
        />{{ t('status.offline') }}
      </div>
      <div
        v-if="error"
        class="global-error"
        role="alert"
      >
        <Icon
          name="CircleAlert"
          :size="17"
        /><span>{{ messageText(error) }}</span
        ><button
          class="button subtle compact"
          @click="
            error = '';
            !active
              ? connections.length && requestConnect(connections[0])
              : refreshObjects();
          "
        >
          {{ t('common.retry') }}</button
        ><button
          class="icon-button"
          :aria-label="t('status.closeError')"
          @click="error = ''"
        >
          <Icon
            name="X"
            :size="14"
          />
        </button>
      </div>

      <section
        v-if="showHistory"
        class="history-page"
      >
        <div class="page-heading">
          <div>
            <div class="eyebrow">{{ t('history.eyebrow') }}</div>
            <h1>{{ t('nav.history') }}<span class="heading-dot">.</span></h1>
            <p>{{ t('history.subtitle') }}</p>
          </div>
          <button
            class="button secondary"
            :disabled="!history.length || busy"
            @click="clearHistory"
          >
            <Icon
              name="Trash2"
              :size="15"
            />{{ t('history.clear') }}
          </button>
        </div>
        <div class="history-toolbar">
          <label class="explorer-search"
            ><Icon
              name="Search"
              :size="15" /><input
              v-model="historySearch"
              :placeholder="t('history.searchPlaceholder')"
              :aria-label="t('history.search')" /></label
          ><span>{{
            t('history.count', {
              count: filteredHistory.length.toLocaleString(locale),
            })
          }}</span>
        </div>
        <div class="history-list">
          <article
            v-for="item in filteredHistory"
            :key="item.id"
            class="history-entry"
          >
            <Icon
              :name="item.status === 'success' ? 'CircleCheck' : 'CircleAlert'"
              :class="item.status"
              :size="17"
            />
            <div>
              <div class="history-entry-meta">
                <strong>{{ item.connectionName }}</strong><span>{{
                  new Date(item.createdAt).toLocaleString(locale)
                }}</span
                ><span>{{ item.duration }} ms</span
                ><span v-if="item.status === 'success'"
                  >{{ item.rowCount }} {{ t('common.rows') }}</span
                >
              </div>
              <pre>{{ item.sql }}</pre>
              <p
                v-if="item.error"
                class="error-text"
              >
                {{ messageText(item.error) }}
              </p>
            </div>
            <button
              class="button subtle compact"
              :disabled="busy"
              @click="reuseHistory(item)"
            >
              {{ t('history.openEditor')
              }}<Icon
                name="ArrowUpRight"
                :size="14"
              />
            </button>
          </article>
          <div
            v-if="!filteredHistory.length"
            class="result-empty"
          >
            <Icon
              name="History"
              :size="32"
            />
            <h3>
              {{
                historySearch ? t('history.noMatches') : t('history.firstQuery')
              }}
            </h3>
            <p>
              {{
                historySearch ? t('history.trySearch') : t('history.emptyHint')
              }}
            </p>
          </div>
        </div>
      </section>

      <template v-else>
        <div class="page-heading workspace-heading">
          <div>
            <div class="eyebrow"><span></span>{{ t('editor.eyebrow') }}</div>
            <h1>
              {{ selectedObject ? selectedObject.name : t('editor.title')
              }}<span class="heading-dot">.</span>
            </h1>
            <p>{{ objectSubtitle }}</p>
          </div>
          <button
            v-if="!active"
            class="button secondary"
            :disabled="!!connecting"
            @click="
              sideMode = 'connections';
              sidebarOpen = true;
            "
          >
            <Icon
              :name="connecting ? 'LoaderCircle' : 'Plug'"
              :class="{ spinning: !!connecting }"
              :size="16"
            />{{
              connecting ? t('common.connecting') : t('connections.choose')
            }}
          </button>
        </div>

        <section
          v-if="selectedObject"
          class="object-panel panel"
        >
          <header class="panel-tabs">
            <button
              :class="{ active: objectView === 'structure' }"
              :disabled="exploring || databaseBusy || !!connecting"
              @click="loadObjectView('structure')"
            >
              <Icon
                name="Columns3"
                :size="15"
              />{{ t('explorer.structure')
              }}<span v-if="loadedObjectViews.has('structure')">{{
                objectDetails.columns.length
              }}</span></button
            ><button
              :class="{ active: objectView === 'definition' }"
              :disabled="exploring || databaseBusy || !!connecting"
              @click="loadObjectView('definition')"
            >
              <Icon
                name="Code2"
                :size="15"
              />{{ t('explorer.definition') }}</button
            ><template v-if="selectedObject.type === 'TABLE'"
              ><button
                v-for="view in ['triggers', 'indexes']"
                :key="view"
                :class="{ active: objectView === view }"
                :disabled="exploring || databaseBusy || !!connecting"
                @click="loadObjectView(view)"
              >
                <Icon
                  :name="view === 'triggers' ? 'Zap' : 'KeyRound'"
                  :size="15"
                />{{
                  t(
                    view === 'triggers'
                      ? 'explorer.triggers'
                      : 'explorer.indexes',
                  )
                }}<span v-if="loadedObjectViews.has(view)">{{
                  objectDetails[view].length
                }}</span>
              </button></template
            >
            <div class="spacer"></div>
            <button
              v-if="canReadObject"
              class="button primary compact"
              :disabled="exploring || databaseBusy"
              @click="previewObject()"
            >
              <Icon
                name="Table2"
                :size="14"
              />{{ t('explorer.showData') }}</button
            ><button
              class="icon-button"
              :aria-label="t('explorer.closeObject')"
              @click="selectedObject = null"
            >
              <Icon
                name="X"
                :size="15"
              />
            </button>
          </header>
          <DefinitionSettings
            v-if="objectView === 'definition'"
            :model-value="objectDetails.pendingOptions ?? definitionSettings"
            :catalog="objectDetails?.oracleCatalog"
            :database-type="active.type"
            :object-type="selectedObject.type"
            :disabled="exploring || databaseBusy || !!connecting"
            @apply="regenerateDefinition"
          />
          <div
            v-if="exploring"
            class="result-empty"
          >
            <Icon
              name="LoaderCircle"
              class="spinning"
              :size="28"
            />
            <p>{{ t('explorer.loading') }}</p>
          </div>
          <div
            v-else-if="objectLoadError"
            class="result-empty"
          >
            <p
              class="error-text"
              role="alert"
            >
              {{ messageText(objectLoadError) }}
            </p>
            <button
              class="button secondary"
              @click="loadObjectView(objectView)"
            >
              {{ t('common.retry') }}
            </button>
          </div>
          <TableObjects
            v-else-if="objectView === 'triggers' || objectView === 'indexes'"
            :kind="objectView"
            :items="objectDetails[objectView] || []"
            @open="openObject"
          /><ObjectStructure
            v-else-if="
              objectView === 'structure' &&
              objectDetails &&
              (objectDetails.columns.length || canReadObject)
            "
            :columns="objectDetails.columns"
            :comment="objectDetails.comment"
            :comments-supported="objectDetails.commentsSupported !== false"
          />
          <div
            v-else-if="objectView === 'structure'"
            class="result-empty"
          >
            <Icon
              :name="objectIcon(selectedObject.type)"
              :size="30"
            />
            <h3>{{ t('explorer.noColumns') }}</h3>
            <p>{{ t('explorer.definitionHint') }}</p>
            <button
              class="button secondary"
              :disabled="exploring || databaseBusy || !!connecting"
              @click="loadObjectView('definition')"
            >
              {{ t('explorer.showDefinition') }}
            </button>
          </div>
          <div
            v-else
            class="definition-view"
          >
            <button
              class="button subtle compact"
              :disabled="!objectDetails?.definition"
              @click="copyDefinition"
            >
              <Icon
                name="Copy"
                :size="14"
              />{{ t('common.copy') }}
            </button>
            <pre><code v-html="definitionHtml"></code></pre>
          </div>
        </section>

        <div
          v-else
          ref="queryArea"
          class="query-workspace"
        >
          <section
            class="editor-panel panel"
            :style="{ height: editorHeight + 'px' }"
          >
            <div
              class="query-tabs"
              role="tablist"
              :aria-label="t('editor.tabs')"
            >
              <div
                v-for="item in tabs"
                :key="item.id"
                :class="['query-tab', { active: currentTabId === item.id }]"
              >
                <button
                  role="tab"
                  :aria-selected="currentTabId === item.id"
                  :title="item.connectionName || t('editor.unassigned')"
                  @click="selectTab(item.id)"
                >
                  <DatabaseIcon
                    v-if="item.databaseType"
                    :type="item.databaseType"
                    aria-hidden="true"
                  />
                  <Icon
                    v-else
                    name="FileCode2"
                    :size="14"
                  />{{ t('editor.tab', { number: item.id }) }}
                  <small class="query-tab-connection">{{
                    item.connectionName || t('editor.unassigned')
                  }}</small>
                  <Icon
                    v-if="item.execution"
                    name="LoaderCircle"
                    class="spinning"
                    :size="12"
                  />
                  <span
                    v-if="item.sql"
                    class="unsaved-dot"
                    :title="t('editor.savedLocally')"
                  ></span></button
                ><button
                  class="tab-close"
                  :disabled="!!item.execution"
                  :aria-label="
                    t('editor.closeNamed', {
                      name: t('editor.tab', { number: item.id }),
                    })
                  "
                  @click="closeTab(item.id)"
                >
                  <Icon
                    name="X"
                    :size="12"
                  />
                </button>
              </div>
              <button
                class="icon-button new-tab-button"
                :aria-label="t('editor.newQuery')"
                :title="t('editor.newTab')"
                @click="newTab()"
              >
                <Icon
                  name="Plus"
                  :size="16"
                />
              </button>
              <div class="spacer"></div>
              <span class="editor-dialect">{{
                databaseNames[tab.databaseType] || 'SQL'
              }}</span>
            </div>
            <div class="worksheet-binding">
              <template v-if="tab.connectionId">
                <Icon
                  name="Plug"
                  :size="13"
                />
                <strong>{{ tab.connectionName }}</strong>
                <span
                  v-if="queryProfile"
                  class="worksheet-target"
                  >{{
                    queryProfile.type === 'sqlite'
                      ? queryProfile.filename
                      : accountLogin(queryProfile) +
                        '@' +
                        databaseAddress(queryProfile)
                  }}</span
                >
                <span class="worksheet-state">{{
                  t(querySession ? 'common.connected' : 'common.disconnected')
                }}</span>
                <button
                  v-if="querySession"
                  class="icon-button worksheet-disconnect"
                  :aria-label="t('connections.disconnect')"
                  :title="t('connections.disconnectShort')"
                  :disabled="busy || queryState?.exploring || !!connecting"
                  @click="disconnect(tab.connectionId)"
                >
                  <Icon
                    name="Unplug"
                    :size="13"
                  />
                </button>
                <button
                  v-if="!querySession"
                  class="button subtle compact"
                  :disabled="!!connecting"
                  @click="reconnectWorksheet"
                >
                  {{ t('connections.reconnectShort') }}
                </button>
              </template>
              <label v-else
                >{{ t('editor.assignConnection') }}
                <select
                  :value="''"
                  :disabled="!!connecting"
                  :aria-label="t('editor.assignConnection')"
                  @change="assignCurrentTab($event.target.value)"
                >
                  <option
                    value=""
                    disabled
                  >
                    {{ t('connections.choose') }}
                  </option>
                  <option
                    v-for="profile in connections"
                    :key="profile.id"
                    :value="profile.id"
                  >
                    {{ profile.name }}
                  </option>
                </select>
              </label>
            </div>
            <div
              class="editor-toolbar"
              :class="{ running: busy }"
            >
              <div class="run-controls">
                <button
                  class="button primary run-button"
                  :title="t('editor.selectionHint')"
                  :disabled="queryBlocked || !tab.sql.trim()"
                  @click="run()"
                >
                  <Icon
                    :name="busy ? 'LoaderCircle' : 'Play'"
                    :class="{ spinning: busy }"
                    :size="14"
                    :fill="busy ? 'none' : 'currentColor'"
                  />{{
                    busy
                      ? scriptProgress
                        ? t('editor.scriptProgress', scriptProgress)
                        : t('editor.running')
                      : t('editor.run')
                  }}<kbd v-if="!busy">Ctrl ↵</kbd></button
                ><button
                  v-if="!busy"
                  class="button secondary compact"
                  :disabled="queryBlocked || !tab.sql.trim()"
                  :title="t('editor.runCurrent')"
                  :aria-label="t('editor.runCurrent')"
                  @click="runCurrent"
                >
                  F8</button
                ><button
                  v-if="!busy"
                  class="button secondary compact"
                  :disabled="queryBlocked || !tab.sql.trim()"
                  :title="t('editor.runFromLine')"
                  :aria-label="t('editor.runFromLine')"
                  @click="runScript"
                >
                  F9</button
                ><button
                  v-if="busy"
                  class="button secondary compact"
                  @click="cancelQuery"
                >
                  <Icon
                    name="Square"
                    :size="12"
                  />{{ t('editor.cancel') }}</button
                ><label
                  class="stop-on-error"
                  :title="t('editor.stopOnError')"
                >
                  <span class="switch">
                    <input
                      v-model="tab.stopOnError"
                      role="switch"
                      type="checkbox"
                      :aria-label="t('editor.stopOnError')"
                      :disabled="busy"
                    />
                    <span></span>
                  </span>
                  <span>{{ t('editor.stopOnError') }}</span>
                </label>
              </div>
              <div class="editor-toolbar-right">
                <label class="row-limit"
                  >{{ t('editor.limit')
                  }}<select
                    v-model.number="rowLimit"
                    :aria-label="t('editor.resultLimit')"
                  >
                    <option
                      v-for="limit in [100, 1000, 10000]"
                      :key="limit"
                      :value="limit"
                    >
                      {{
                        t('results.rowCount', {
                          count: limit.toLocaleString(locale),
                        })
                      }}
                    </option>
                  </select></label
                ><span class="toolbar-divider"></span
                ><span
                  v-if="queryProfile?.readOnly"
                  class="readonly-label"
                  ><Icon
                    name="ShieldCheck"
                    :size="13"
                  />{{ t('editor.readOnly') }}</span
                ><span
                  v-else-if="queryProfile"
                  class="write-label"
                  >{{ t('editor.autoCommit') }}</span
                >
              </div>
            </div>
            <SqlEditor
              :key="tab.id"
              ref="editor"
              :model-value="tab.sql"
              :database-type="tab.databaseType"
              :marks="tab.marks"
              :batch-cursor="tab.batchCursor"
              :disabled="busy"
              @update:model-value="updateSql"
              @run="run()"
              @run-current="runCurrent"
              @run-script="runScript"
            />
          </section>
          <WorkspaceSplitter
            v-model="editorPercent"
            class="editor-splitter"
            orientation="horizontal"
            :label="t('layout.editorResize')"
            unit="%"
            :step="2"
            :min="editorMin"
            :max="editorMax"
            :reset-value="50"
            :pixels-per-unit="usableHeight / 100"
            @change="saveLayout"
          />
          <section class="results-panel panel">
            <header class="panel-tabs">
              <button
                :class="{ active: resultView === 'results' }"
                @click="resultView = 'results'"
              >
                <Icon
                  name="Table2"
                  :size="15"
                />{{ t('results.title')
                }}<span v-if="tab.result?.columns.length">{{
                  tab.result.rows.length
                }}</span></button
              ><button
                :class="{ active: resultView === 'log' }"
                @click="resultView = 'log'"
              >
                <Icon
                  name="Terminal"
                  :size="15"
                />{{ t('results.log') }}<span>{{ history.length }}</span
                ><span
                  v-if="tab.error"
                  class="error-indicator"
                ></span>
              </button>
              <div class="spacer"></div>
              <span
                v-if="tab.result && !busy && !tab.error"
                class="query-success"
                ><Icon
                  name="CircleCheck"
                  :size="13"
                />{{ t('results.completed') }}</span
              ><span
                v-if="busy"
                class="query-running"
                ><Icon
                  name="LoaderCircle"
                  :size="13"
                  class="spinning"
                />{{
                  scriptProgress
                    ? t('editor.scriptProgress', scriptProgress)
                    : t('results.running')
                }}</span
              ><button
                class="icon-button"
                :title="t('results.allHistory')"
                :aria-label="t('results.allHistory')"
                @click="showHistory = true"
              >
                <Icon
                  name="History"
                  :size="15"
                />
              </button>
            </header>
            <div
              v-if="tab.error && resultView === 'results'"
              class="query-error"
              :class="{ 'with-result': !!tab.result }"
              role="alert"
            >
              <Icon
                name="CircleAlert"
                :size="24"
              />
              <h3>{{ t('results.failed') }}</h3>
              <pre>{{ messageText(tab.error) }}</pre>
              <span>{{
                tab.result ? t('editor.lastSuccessful') : t('results.errorHint')
              }}</span>
            </div>
            <DataGrid
              v-if="resultView === 'results' && (!tab.error || tab.result)"
              :result="tab.result"
              :load-all="loadExportRows"
              :export-blocked="databaseBusy || exploring"
              :loading="busy || initializing"
            />
            <div
              v-else-if="resultView === 'log'"
              class="execution-log"
            >
              <div
                v-for="item in history.slice(0, 100)"
                :key="item.id"
                class="log-line"
              >
                <span class="log-time">{{
                  new Date(item.createdAt).toLocaleTimeString(locale)
                }}</span><Icon
                  :name="
                    item.status === 'success' ? 'CircleCheck' : 'CircleAlert'
                  "
                  :class="item.status"
                  :size="14"
                />
                <div>
                  <pre>{{ item.sql }}</pre>
                  <span
                    >{{ item.connectionName
                    }}<span class="dot-separator">·</span
                    >{{ item.duration }} ms<span class="dot-separator">·</span
                    >{{
                      item.error
                        ? messageText(item.error)
                        : t('results.rowCount', { count: item.rowCount })
                    }}</span
                  >
                </div>
                <button
                  class="icon-button"
                  :disabled="busy"
                  :aria-label="t('history.openLog')"
                  :title="t('history.openEditor')"
                  @click="reuseHistory(item)"
                >
                  <Icon
                    name="ArrowUpRight"
                    :size="14"
                  />
                </button>
              </div>
              <div
                v-if="!history.length"
                class="result-empty"
              >
                <Icon
                  name="Terminal"
                  :size="26"
                />
                <p>{{ t('history.empty') }}</p>
              </div>
            </div>
          </section>
        </div>
      </template>
      <div
        v-for="state in databaseStates"
        :key="state.profile.id"
        v-show="activityConnection === state.profile.id"
        class="database-activity"
      >
        <QueryActivity
          :session-id="state.sessionId"
          :database-type="state.profile.type"
          :connection-name="state.profile.name"
          :paused="activityConnection !== state.profile.id"
          @closed="activityClosed"
        />
      </div>
      <QueryActivity
        v-if="!databaseStates.length"
        @closed="activityClosed"
      />
      <footer class="statusbar">
        <div>
          <span :class="sessionId ? 'live-dot' : 'disconnected-dot'"></span
          ><span>{{
            sessionId
              ? t('status.ready')
              : connecting
                ? t('common.connecting')
                : t('status.noConnection')
          }}</span
          ><span class="statusbar-separator">/</span
          ><span>{{
            active && sessionId
              ? t('status.objectCount', {
                  database: databaseNames[active.type],
                  count: objects.length,
                })
              : t('status.chooseConnection')
          }}</span>
        </div>
        <div>
          <Icon
            name="ShieldCheck"
            :size="12"
          /><span>{{ t('status.private') }}</span
          ><span class="statusbar-separator">/</span
          ><span class="status-brand">SQLDB</span>
        </div>
      </footer>
    </main>
    <ConnectionModal
      v-if="modalOpen"
      :profile="editProfile"
      :database="editDatabase"
      :mode="hierarchyMode"
      :folders="folders"
      :default-group-id="newDatabaseGroupId"
      @close="modalOpen = false"
      @saved="saved"
    />
    <DatabaseGroupModal
      v-if="folderModalOpen"
      :group="editFolder"
      @close="folderModalOpen = false"
      @saved="folderSaved"
    />
    <ProxyModal
      v-if="proxyDialog"
      :user="proxyDialog.user"
      :proxy="proxyDialog.proxy"
      @close="proxyDialog = null"
      @saved="hierarchySaved"
    />
    <dialog
      ref="runDialog"
      class="modal password-modal"
      aria-labelledby="run-connect-title"
    >
      <h2 id="run-connect-title">{{ t('editor.connectAndRun') }}</h2>
      <p
        v-if="tab.connectionId"
        class="run-target"
      >
        <DatabaseIcon :type="runProfile?.type" />
        <strong>{{ runProfile?.name }}</strong><br />
        {{ runProfile && databaseAddress(runProfile) }}
      </p>
      <form method="dialog">
        <label
          v-if="!tab.connectionId"
          class="field"
        >
          {{ t('editor.assignConnection') }}
          <select
            v-model="runConnectionId"
            autofocus
            @change="nextTick(() => runYes.focus())"
          >
            <option
              value=""
              disabled
            >
              {{ t('connections.choose') }}
            </option>
            <option
              v-for="profile in connections"
              :key="profile.id"
              :value="profile.id"
              :disabled="isQueryBusy(profile.id)"
            >
              {{ profile.name }}
            </option>
          </select>
        </label>
        <footer
          class="modal-footer"
          @keydown.left.prevent="toggleRunAnswer"
          @keydown.right.prevent="toggleRunAnswer"
        >
          <button
            ref="runNo"
            class="button secondary"
            value="no"
          >
            {{ t('common.no') }}
          </button>
          <button
            ref="runYes"
            class="button primary"
            value="yes"
            :autofocus="!!tab.connectionId"
            :disabled="!runProfile || isQueryBusy(runProfile.id)"
          >
            <Icon
              name="Plug"
              :size="15"
            />
            {{ t('common.yes') }}
          </button>
        </footer>
      </form>
    </dialog>
    <dialog
      ref="passwordDialog"
      class="modal password-modal connection-settings"
      aria-labelledby="password-title"
      @cancel.prevent="!connecting && passwordDialog.close()"
    >
      <header class="modal-heading">
        <span class="modal-symbol">
          <Icon
            name="KeyRound"
            :size="20"
          />
        </span>
        <h2 id="password-title">{{ t('connection.connectTitle') }}</h2>
        <button
          class="icon-button"
          :disabled="!!connecting"
          :aria-label="t('common.close')"
          @click="
            passwordDialog.close();
            password = '';
          "
        >
          <Icon name="X" />
        </button>
      </header>
      <p class="muted">
        {{ pendingConnection?.name }} · {{ pendingConnection?.username }}@{{
          pendingConnection ? databaseAddress(pendingConnection) : ''
        }}
      </p>
      <p
        v-if="pendingConnection?.proxySchema"
        class="field-help"
      >
        {{ t('hierarchy.proxyPassword', { name: pendingConnection.username }) }}
      </p>
      <p
        v-if="connectingDatabase && pendingConnection?.proxies?.length"
        class="field-help"
      >
        {{ t('hierarchy.batchPassword') }}
      </p>
      <form
        @submit.prevent="
          connectingDatabase
            ? passwordDialog.close('batch')
            : connect(pendingConnection, password, rememberPassword)
        "
      >
        <label class="field"
          >{{ t('connection.password')
          }}<input
            v-model="password"
            type="password"
            autocomplete="current-password"
            maxlength="10000"
            autofocus
            :disabled="!!connecting" /></label
        ><label class="check-field"
          ><input
            v-model="rememberPassword"
            type="checkbox"
            :disabled="!!connecting"
          />
          {{ t('connection.savePassword') }}</label
        >
        <p class="field-help">
          {{
            t(
              rememberPassword
                ? 'connection.passwordStorageHelp'
                : 'connection.passwordSession',
            )
          }}
        </p>
        <p
          v-if="passwordError"
          class="error-message"
          role="alert"
        >
          {{ messageText(passwordError) }}
        </p>
        <footer class="modal-footer">
          <button
            type="button"
            class="button secondary"
            :disabled="!!connecting"
            @click="
              passwordDialog.close();
              password = '';
            "
          >
            {{ t('common.cancel') }}</button><button
            class="button primary"
            :disabled="!!connecting"
          >
            <Icon
              :name="connecting ? 'LoaderCircle' : 'Plug'"
              :class="{ spinning: !!connecting }"
              :size="15"
            />{{ connecting ? t('common.connecting') : t('common.connect') }}
          </button>
        </footer>
      </form>
    </dialog>
    <dialog
      ref="helpDialog"
      class="modal help-modal"
      aria-labelledby="help-title"
    >
      <header class="modal-heading">
        <span class="modal-symbol"
          ><Icon
            name="Database"
            :size="23" /></span
        ><button
          class="icon-button"
          :aria-label="t('common.close')"
          @click="helpDialog.close()"
        >
          <Icon name="X" />
        </button>
      </header>
      <h2 id="help-title">
        {{ t('help.welcome') }}<span class="heading-dot">.</span>
      </h2>
      <p>{{ t('help.subtitle') }}</p>
      <div class="help-section">
        <h3>{{ t('help.startTitle') }}</h3>
        <p>{{ t('help.start') }}</p>
        <h3>{{ t('help.sqlTitle') }}</h3>
        <p><kbd>Ctrl + Enter</kbd> {{ t('help.sql') }}</p>
        <p><kbd>F8</kbd> {{ t('help.f8') }} <kbd>F9</kbd> {{ t('help.f9') }}</p>
        <h3>{{ t('help.installTitle') }}</h3>
        <p>
          {{ t('help.install') }} <code>npm run build</code> {{ t('help.and') }}
          <code>npm start</code>.
        </p>
        <h3>{{ t('help.localTitle') }}</h3>
        <p>
          {{ t('help.local') }} <code>data/</code>{{ t('help.logPrivacy') }}
        </p>
      </div>
      <footer class="modal-footer">
        <button
          class="button primary"
          @click="helpDialog.close()"
        >
          {{ t('help.begin')
          }}<Icon
            name="ArrowUpRight"
            :size="15"
          />
        </button>
      </footer>
    </dialog>
    <Transition name="toast"
      ><div
        v-if="toast"
        class="toast-message"
        role="status"
      >
        <Icon
          :name="
            toast.key === 'hierarchy.connectFailure'
              ? 'CircleAlert'
              : 'CircleCheck'
          "
          :size="17"
        />{{ t(toast.key, toast.params) }}
      </div></Transition
    >
  </div>
</template>
