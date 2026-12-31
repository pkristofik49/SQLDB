<script setup>
import { t, locale, theme, syntaxTheme, messageText } from './preferences';
import {
  themes,
  selectedTheme,
  activeTheme,
  loadThemes,
  themeName,
  themeSwatch,
  themeOptionName,
  syntaxPalettes,
  paletteName,
} from './appearance';
import {
  ref,
  computed,
  watch,
  onMounted,
  onBeforeUnmount,
  nextTick,
} from 'vue';
import Icon from './components/AppIcon.vue';
import DbmsOutput from './components/DbmsOutput.vue';
import EditorSwitch from './components/EditorSwitch.vue';
import { emptyOutput, appendOutput } from '../shared/dbms-output';
import DatabaseIcon from './components/DatabaseIcon.vue';
import ConnectionModal from './components/ConnectionModal.vue';
import ConnectionTree from './components/ConnectionTree.vue';
import ExplorerSchemas from './components/ExplorerSchemas.vue';
import ExplorerActions from './components/ExplorerActions.vue';
import { copyExplorerSelection } from './explorer-selection';
import ProxyModal from './components/ProxyModal.vue';
import DatabaseGroupModal from './components/DatabaseGroupModal.vue';
import WorkspaceSplitter from './components/WorkspaceSplitter.vue';
import PaneToggle from './components/PaneToggle.vue';
import SidebarPanes from './components/SidebarPanes.vue';
import ProjectsPane from './components/ProjectsPane.vue';
import ProjectFiles from './components/ProjectFiles.vue';
import { useWorkspaceLayout } from './workspace-layout';
import {
  accountLogin,
  connectionTree,
  databaseAddress,
  databaseNames,
  liveConnectionIds,
  projectAccountLabel,
} from './connection-tree';
import SqlEditor from './components/SqlEditor.vue';
import DataGrid from './components/DataGrid.vue';
import QueryActivity from './components/QueryActivity.vue';
import ObjectStructure from './components/ObjectStructure.vue';
import DefinitionSettings from './components/DefinitionSettings.vue';
import { useDefinitionSettings } from './definition-settings';
import TableObjects from './components/TableObjects.vue';
import { api } from './api';
import { gridStyles } from '../shared/grid';
import { connectionTarget, worksheetConnection } from './workspace';
import { useWorkspaceTabs } from './workspace-tabs';
import WorkspaceTabs from './components/WorkspaceTabs.vue';
import AppSettings from './components/AppSettings.vue';
import SessionBrowser from './components/SessionBrowser.vue';
import UnitTests from './components/UnitTests.vue';
import SchemaCompare from './components/SchemaCompare.vue';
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
  omitOracleTriggerEnable,
  splitSqlStatements,
  statementAtCursor,
  statementsFromCursorLine,
} from './sql-statements';

const build = ref(import.meta.env.SQLDB_BUILD);
const version = computed(() => {
  const { version, commit } = build.value;
  return commit ? `${version} · ${commit}` : version;
});
const settings = ref(null);
const settingsError = ref('');
async function loadSettings() {
  settingsError.value = '';
  try {
    settings.value = await api('/settings');
  } catch (e) {
    settingsError.value = e.message;
  }
}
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
  hierarchyMode = ref('database'),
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
const fileProject = ref('');
function browseFiles(id) {
  fileProject.value = id;
  sidebarOpen.value = true;
  sideMode.value = 'files';
  showHistory.value = false;
}
const sidebarOpen = ref(window.innerWidth > 680),
  sideMode = ref('explorer'),
  objectSearch = ref('');
const sidebarSplit = computed(
  () =>
    sideMode.value === 'explorer' &&
    !connectionsCollapsed.value &&
    !explorerCollapsed.value,
);
const historySearch = ref(''),
  showHistory = ref(false);
const editor = ref(null),
  rowLimit = ref(1000),
  installPrompt = ref(null),
  settingsOpen = ref(false),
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
const databases = ref(new Map());
const {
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
  openMonitor,
  openTests,
  openComparison,
  openDetail,
  closeTab,
  closeDetails,
} = useWorkspaceTabs({
  defaultSql,
  initializing,
  connections,
  databases,
  notify,
  onSelect: selected,
  onClose: releaseWorksheet,
});
const resultView = computed({
  get: () => tab.value.resultView,
  set: (view) => (tab.value.resultView = view),
});
const selectedObject = computed(() => tab.value.object);
const objectName = computed(
  () => selectedObject.value?.label ?? selectedObject.value?.name,
);
const propertiesOnly = computed(() =>
  ['DATABASE LINK', 'RECYCLE BIN'].includes(selectedObject.value?.type),
);
const objectDetails = computed(() => tab.value.details);
const objectView = computed(() => tab.value.view);
const loadedObjectViews = computed(() => tab.value.loaded);
const objectLoadError = computed(() => tab.value.error);
const { definitionSettings, saveDefinitionSettings, optionsForDefinition } =
  useDefinitionSettings(active, selectedObject);
const definitionText = computed(() => {
  let sql = objectDetails.value?.definition ?? '';
  if (active.value?.type !== 'oracle') return sql;
  const options = objectDetails.value?.settings ?? definitionSettings.value;
  if (options?.omitEditionClause) sql = omitOracleEditionClause(sql);
  if (options?.omitTriggerEnable && selectedObject.value?.type === 'TRIGGER')
    sql = omitOracleTriggerEnable(sql);
  return sql;
});
const definitionHtml = computed(() =>
  highlightSql(
    definitionText.value || t('explorer.definitionUnavailable'),
    active.value?.type,
  ),
);
const activeState = computed(() => databases.value.get(active.value?.id));
const sessionId = computed(() => activeState.value?.sessionId ?? '');
const objects = computed(() => activeState.value?.objects ?? []);
const exploring = computed(
  () =>
    !!activeState.value?.exploring ||
    schemaBrowserBusy(activeState.value?.otherSchemas),
);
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
const writable = computed(() => queryProfile.value?.readOnly === false);
const autoCommit = computed(
  () =>
    writable.value &&
    (tab.value.autoCommit ?? queryProfile.value.autoCommit !== false),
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
const transactionDisabled = computed(
  () =>
    !writable.value ||
    autoCommit.value ||
    !querySession.value ||
    queryBlocked.value,
);
const databaseStates = computed(() => [...databases.value.values()]);
const comparisons = computed(() => tabs.value.filter((doc) => doc.compare));
const testTabs = computed(() => tabs.value.filter((doc) => doc.tests));
const connectionGroups = computed(() =>
  connectionTree(catalog.value, connections.value),
);
const explorerId = ref('');
const explorerOptions = computed(() =>
  connectionGroups.value
    .map((db) => ({
      id: db.id,
      name: db.name,
      type: db.type,
      states: liveConnectionIds(db, databases.value).map((key) =>
        databases.value.get(key),
      ),
    }))
    .filter((option) => option.states.length),
);
const explorerDatabase = computed(
  () =>
    explorerOptions.value.find((db) => db.id === explorerId.value) ??
    explorerOptions.value[0],
);
const explorerStates = computed(() => explorerDatabase.value?.states ?? []);
const explorerTree = ref(null);
const explorerBusy = computed(() =>
  explorerStates.value.some((state) => isQueryBusy(state.profile.id)),
);
watch(explorerOptions, (options) => {
  if (!options.some((db) => db.id === explorerId.value))
    explorerId.value = options[0]?.id ?? '';
});
watch(
  () =>
    explorerStates.value.filter(
      (state) =>
        !state.loaded && !state.catalogError && !isQueryBusy(state.profile.id),
    ),
  (states) => {
    for (const state of states) refreshObjects(state.profile.id);
  },
);
function refreshExplorer() {
  for (const state of explorerStates.value) refreshObjects(state.profile.id);
}
function refreshAfterAction() {
  for (const state of explorerStates.value)
    refreshObjects(state.profile.id, true);
}
function explorerBlocked(state) {
  return !!connecting.value || isQueryBusy(state.profile.id);
}
async function activateAccount(profile, databaseId) {
  if (await requestConnect(profile)) explorerId.value = databaseId;
}
// Explorer requests may use a different account than the selected worksheet.
const activityId = ref(null);
const activityState = computed(
  () =>
    databases.value.get(activityId.value) ??
    activeState.value ??
    queryState.value ??
    explorerStates.value[0] ??
    databaseStates.value.at(-1),
);
const pendingOptions = ref({});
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
    !!databases.value.get(id)?.refreshingGroup ||
    databases.value.get(id)?.monitoring ||
    databases.value.get(id)?.testing ||
    databases.value.get(id)?.comparing ||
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
  return `${active.value.name} / ${object.schema} / ${kind}`;
});
const objectIcon = (type) => objectKinds[type]?.icon || 'FileCode2';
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
function hierarchyModal(mode, database = null, profile = null) {
  newDatabaseGroupId.value = null;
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
  editFolder.value = group;
  folderModalOpen.value = true;
}
async function folderSaved() {
  folderModalOpen.value = false;
  if (!editFolder.value) sideMode.value = 'connections';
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
  if (result.database && !editProfile.value) sideMode.value = 'connections';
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
async function deleteEntry(mode, entry) {
  const database = mode === 'database';
  const key = database
    ? 'hierarchy.removeConfirm'
    : connections.value.some((item) => item.parentUserId === entry.id)
      ? 'hierarchy.removeUserConfirm'
      : 'connections.removeConfirm';
  if (!confirm(t(key, { name: entry.name }))) return false;
  const resource = database ? 'databases' : 'connections';
  const result = await api(`/${resource}/${entry.id}`, { method: 'DELETE' });
  await reloadConnections(result.affectedIds ?? [entry.id]);
  notify('connections.removed');
  return true;
}
async function removeFromTree(mode, entry) {
  try {
    await deleteEntry(mode, entry);
  } catch (cause) {
    error.value = cause.message;
  }
}
function selected(item) {
  activityId.value = null;
  showHistory.value = false;
  const state = worksheetConnection(item, databases.value);
  if (item.projectId && state?.sessionId && state.profile.databaseId)
    explorerId.value = state.profile.databaseId;
  active.value =
    state?.profile ??
    connections.value.find(
      (profile) =>
        profile.id === item.connectionId &&
        connectionTarget(profile) === item.target,
    ) ??
    null;
  error.value = state?.error ?? '';
}
async function releaseWorksheet(item) {
  const state = worksheetConnection(item, databases.value);
  if (!state?.sessionId || state.profile.readOnly) return;
  const session = state.sessionId;
  try {
    await api(`/sessions/${session}/worksheets/${item.id}`, {
      method: 'DELETE',
    });
  } catch (e) {
    handleError(e, item.connectionId, session);
  }
}
function invalidateConnection(id, expectedSession) {
  const state = databases.value.get(id);
  if (!state || (expectedSession && state.sessionId !== expectedSession))
    return;
  const closedSession = state.sessionId;
  state.sessionId = '';
  if (activityId.value === id) activityId.value = null;
  state.objects = [];
  state.loaded = false;
  for (const item of tabs.value) {
    if (item.connectionId === id && typeof item.sql === 'string') {
      item.transactionActive = false;
      item.autoCommit = null;
    }
    if (
      item.connectionId === id &&
      item.execution?.sessionId === closedSession
    ) {
      item.execution.cancelled = true;
      item.execution = null;
    }
  }
  closeDetails(id);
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
function connectOnly(profile) {
  return requestConnect(profile, { background: true });
}
function requestConnect(profile, options = {}) {
  if (!profile || connecting.value) return;
  profile =
    connections.value.find((entry) => entry.id === profile.id) ?? profile;
  const preferred = options.tabId ?? null;
  const project = options.projectId ?? '';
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
    if (options.background) return true;
    const selected = selectConnection(profile, preferred, project);
    sideMode.value = 'explorer';
    return selected;
  }
  if (profile.type === 'sqlite' || profile.hasSavedPassword)
    return connect(profile, undefined, undefined, options);
  return promptPassword(profile, '', options);
}
async function promptPassword(profile, message = '', options = {}) {
  pendingOptions.value = options;
  pendingConnection.value = profile;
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
    pendingOptions.value = {};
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
    request(path, options) {
      activityId.value = this.profile.id;
      return api(`/sessions/${this.sessionId}/${path}`, options);
    },
    objects: [],
    loaded: false,
    catalogError: '',
    exploring: false,
    error: '',
    closedGroups: new Set(),
    schemaExpansion: new Map(),
    otherSchemas: createSchemaBrowser(),
  });
  connections.value = connections.value.map((item) =>
    item.id === profile.id
      ? data.profile
      : item.credentialId && item.credentialId === data.profile.credentialId
        ? { ...item, hasSavedPassword: data.profile.hasSavedPassword }
        : item,
  );
  if (queryState.value?.profile.id === profile.id) active.value = data.profile;
  return data.profile;
}
async function connect(
  profile,
  secret,
  remember,
  options = pendingOptions.value,
) {
  const { tabId, projectId, background } = options;
  connecting.value = profile.id;
  if (!background) error.value = '';
  try {
    const body = {};
    if (secret !== undefined) body.password = secret;
    if (remember !== undefined) body.savePassword = remember;
    const opened = await openSession(profile, body);
    // A slow reconnect must not take focus back from another window.
    const selected =
      !background &&
      (tabId == null || tab.value.id === tabId) &&
      selectConnection(opened, tabId, projectId);
    if (selected) sideMode.value = 'explorer';
    password.value = '';
    if (explorerStates.value.includes(databases.value.get(profile.id)))
      await refreshObjects(profile.id);
    const success = background || selected;
    if (passwordDialog.value?.open)
      passwordDialog.value.close(success ? 'connected' : '');
    notify('connections.connectedTo', { name: profile.name });
    return success;
  } catch (e) {
    if (pendingConnection.value) passwordError.value = e.message;
    else if (profile.type !== 'sqlite' && secret === undefined)
      return promptPassword(profile, e.message, options);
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
async function refreshObjects(id = active.value?.id, keepBranches = false) {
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
  state.catalogError = '';
  if (keepBranches) {
    for (const entry of Object.values(state.otherSchemas.entries)) {
      entry.objects = null;
      entry.error = '';
    }
  } else state.otherSchemas = createSchemaBrowser();
  try {
    const previousGroups = new Set(
      buildObjectTree(state.objects, {
        databaseType: state.profile.type,
      }).flatMap((schema) =>
        schema.groups.map((group) => `${schema.name}:${group.type}`),
      ),
    );
    const catalog = await state.request('objects');
    if (databases.value.get(id) !== state || state.sessionId !== session)
      return;
    state.objects = catalog;
    state.emptyGroups = null;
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
    if (state.sessionId === session) state.catalogError = e.message;
    if (e.status === 410) handleError(e, id, session);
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
function newQuery() {
  if (tab.value.connectionId && !queryProfile.value)
    return notify('editor.connectionChanged');
  if (newTab('', queryProfile.value)) nextTick(() => editor.value?.focus());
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
    if (!target.connectionId || !settings.value?.autoConnectOnRun) {
      runConnectionId.value = '';
      const answer = await showDialog(runDialog.value);
      if (answer !== 'yes' || target !== tab.value) return;
    }
    const profile = runProfile.value;
    if (!profile || isQueryBusy(profile.id)) return;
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
function changeServerOutput(enabled) {
  const doc = tab.value;
  doc.serverOutput = enabled;
  if (enabled) doc.resultView = 'output';
  else if (doc.resultView === 'output') doc.resultView = 'results';
}
function changeAutoCommit(event) {
  const input = event.target;
  if (input.checked && tab.value.transactionActive) {
    input.checked = false;
    return notify('editor.pendingTransaction');
  }
  tab.value.autoCommit = input.checked;
}
function finishTransaction(sql) {
  if (transactionDisabled.value) return;
  if (queryProfile.value.type === 'sqlite' && !tab.value.transactionActive)
    return notify('editor.noTransaction');
  return executeStatements([{ sql }], false, true);
}
async function executeStatements(
  statements,
  isScript = false,
  control = false,
) {
  if (!querySession.value || queryBlocked.value) return;
  if (!statements.length) return notify('editor.noStatements');
  const target = tab.value,
    state = queryState.value;
  const execution = {
    id: ++executionId,
    sessionId: state.sessionId,
    autoCommit: autoCommit.value,
    serverOutput:
      !control && target.databaseType === 'oracle' && target.serverOutput,
    cancelled: false,
    progress: isScript ? { current: 1, total: statements.length } : null,
  };
  activityId.value = state.profile.id;
  target.execution = execution;
  const current = () =>
    target.execution?.id === execution.id &&
    !execution.cancelled &&
    state.sessionId === execution.sessionId &&
    databases.value.get(target.connectionId) === state;
  const limit = rowLimit.value;
  let lastSuccess = null,
    failures = 0;
  if (!control) {
    for (const { line } of statements) delete target.marks[line];
    target.dbmsOutput = emptyOutput();
    target.result = null;
    resultView.value = 'results';
  }
  if (isScript) target.batchCursor = null;
  error.value = '';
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
          body: {
            sql,
            limit,
            worksheetId: target.id,
            autoCommit: execution.autoCommit,
            ...(execution.serverOutput ? { serverOutput: true } : {}),
          },
        });
      } catch (e) {
        if (!current()) return;
        if (execution.serverOutput)
          appendOutput(target.dbmsOutput, e.dbmsOutput);
        if (e.transactionActive !== undefined)
          target.transactionActive = e.transactionActive;
        if (!control) target.marks[line] = { error: e.message };
        else target.resultView = 'results';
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
      target.transactionActive = !!result.transactionActive;
      if (execution.serverOutput)
        appendOutput(target.dbmsOutput, result.dbmsOutput);
      if (control) {
        notify('editor.transactionDone', { sql });
        continue;
      }
      // When statements share a line, keep any error visible.
      target.marks[line] ??= {};
      lastSuccess = caret;
      target.result = {
        ...result,
        databaseType: target.databaseType,
        sessionId: execution.sessionId,
        worksheetId: target.id,
      };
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
      if (
        execution.serverOutput &&
        !target.error &&
        !target.result?.columns?.length &&
        (target.dbmsOutput.lines.length || target.dbmsOutput.error) &&
        target.resultView === 'results'
      )
        target.resultView = 'output';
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

async function loadExportRows(result, table) {
  const id = result.log?.connectionId;
  const state = databases.value.get(id);
  const session = result.sessionId;
  if (!session || state?.sessionId !== session)
    throw new Error(t('export.connectionClosed'));
  if (isConnectionBusy(id) || state.exploring) throw new Error(t('error.busy'));
  state.exporting = true;
  try {
    const data = await state.request(table ? 'export-key' : 'export', {
      method: 'POST',
      body: {
        ...(table ?? { sql: result.log.sql }),
        worksheetId: result.worksheetId,
      },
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

function openFromExplorer(object, source) {
  if (!projectId.value) return openObject(object, source);
  // The merged tree can show the same object through several accounts.
  const candidates = explorerStates.value.filter((state) =>
    projectFor(state.profile),
  );
  const preferred = candidates.find((state) => state === activeState.value);
  if (preferred === source) return openObject(object, source);
  function contains(state) {
    if (!state) return false;
    const matches = (entry) =>
      entry.schema === object.schema &&
      entry.type === object.type &&
      entry.name === object.name;
    return (
      state.objects.some(matches) ||
      state.otherSchemas.entries[object.schema]?.objects?.some(matches)
    );
  }
  const state = contains(preferred) ? preferred : candidates.find(contains);
  return openObject(object, state ?? source);
}
async function openObject(object, state = activeState.value) {
  if (!state?.sessionId || isQueryBusy(state.profile.id) || connecting.value)
    return;
  if (openDetail(object, state.profile)) await loadObjectView(tab.value.view);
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
  const doc = tab.value;
  doc.view = view;
  doc.error = '';
  error.value = '';
  if (doc.loaded.has(view)) return;
  const object = doc.object;
  const state = activeState.value;
  const session = state.sessionId;
  const settings = doc.details.pendingOptions ?? definitionSettings.value;
  state.exploring = true;
  const current = () => tabs.value.includes(doc) && state.sessionId === session;
  try {
    const data = await state.request('details', {
      method: 'POST',
      body: {
        ...object,
        view,
        ...(view === 'definition'
          ? {
              definitionOptions: optionsForDefinition(
                state.profile.type,
                object.type,
                settings,
              ),
            }
          : {}),
      },
    });
    if (current()) {
      if (view === 'definition') {
        if (doc.details.pendingOptions)
          saveDefinitionSettings(settings, state.profile, object);
        doc.details.settings = settings;
        delete doc.details.pendingOptions;
      }
      Object.assign(doc.details, data);
      doc.loaded.add(view);
    }
  } catch (e) {
    if (current()) {
      doc.error = e.message;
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
  tab.value.loaded.delete('definition');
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
  newTab(item.sql, profile, projectFor(profile));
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
      !document.activeElement?.closest(
        '.editor-switch, .transaction-controls',
      )) ||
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
  if (
    action &&
    !tab.value.fileError &&
    !tab.value.empty &&
    !tab.value.monitor &&
    !tab.value.tests &&
    !tab.value.compare &&
    !selectedObject.value &&
    !showHistory.value
  ) {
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
  // Keep the embedded build version offline or without a server checkout.
  api('/health')
    .then((health) => {
      if (health.commit) build.value = health;
    })
    .catch(() => {});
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
        loadSettings(),
        loadThemes(),
      ]);
    const restored = tab.value;
    const demo = connections.value.find(
      (profile) => profile.id === 'demo-sqlite',
    );
    selectTab(restored);
    if (
      demo &&
      !restored.empty &&
      !restored.fileError &&
      ((restored.connectionId === demo.id &&
        restored.target === connectionTarget(demo)) ||
        (!restored.connectionId &&
          (!restored.sql.trim() || restored.sql === defaultSql)))
    ) {
      await connect(demo, undefined, undefined, { tabId: restored.id });
      if (
        tab.value === restored &&
        querySession.value &&
        restored.sql === defaultSql
      )
        await run();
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
  <div
    class="app-shell"
    :class="{ 'grid-configured': !!settings?.grid }"
    :style="gridStyles(settings?.grid)"
  >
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
            { active: sideMode === 'files' && !showHistory },
          ]"
          :title="t('projects.files')"
          :aria-label="t('projects.files')"
          @click="browseFiles(projectId || fileProject)"
        >
          <Icon
            name="Files"
            :size="21"
          />
        </button>
        <button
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
          :title="t('nav.settings')"
          :aria-label="t('nav.settings')"
          @click="settingsOpen = true"
        >
          <Icon
            name="Settings"
            :size="20"
          />
        </button>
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
      class="sidebar"
      :class="{ 'sidebar-hidden': !sidebarOpen }"
      :inert="!sidebarOpen"
      :style="{
        width: sidebarWidth + 'px',
        '--sidebar-width': sidebarWidth + 'px',
      }"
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
      <ProjectFiles
        v-if="sideMode === 'files'"
        v-model="fileProject"
        :projects="projects"
        @close="sideMode = 'explorer'"
      />
      <SidebarPanes
        v-show="sideMode !== 'files'"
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
              <span>{{ t('connections.heading') }}</span>
              <span class="small-count">{{ connections.length }}</span>
              <button
                class="icon-button"
                :title="t('hierarchy.databaseNew')"
                :aria-label="t('hierarchy.databaseNew')"
                :disabled="!!connecting"
                @click="hierarchyModal('database')"
              >
                <Icon
                  name="Plus"
                  :size="16"
                />
              </button>
              <button
                class="icon-button"
                :title="t('groups.new')"
                :aria-label="t('groups.new')"
                @click="openFolder()"
              >
                <Icon
                  name="FolderPlus"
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
              @activate="activateAccount"
              @connect="connectOnly"
              @connect-database="connectDatabase"
              @disconnect="disconnect"
              @disconnect-database="disconnectDatabase"
              @edit-database="(item) => hierarchyModal('database', null, item)"
              @add-user="(item) => hierarchyModal('user', item)"
              @edit-user="
                ({ database, user }) => hierarchyModal('user', database, user)
              "
              @remove-database="removeFromTree('database', $event)"
              @remove-user="removeFromTree('user', $event)"
              @open-proxy="(item) => (proxyDialog = item)"
              @edit-folder="openFolder"
              @remove-folder="removeFolder"
              @add-database="newDatabaseInGroup"
              @move-database="moveDatabase"
            />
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
                :disabled="!explorerDatabase || explorerBusy"
                @click="refreshExplorer"
              >
                <Icon
                  name="RefreshCw"
                  :size="14"
                  :class="{ spinning: explorerStates.some((s) => s.exploring) }"
                />
              </button>
              <PaneToggle
                v-model="explorerCollapsed"
                :expand-label="t('layout.expandExplorer')"
                :collapse-label="t('layout.collapseExplorer')"
              />
            </div>
            <label class="explorer-database">
              <DatabaseIcon
                v-if="explorerDatabase"
                :type="explorerDatabase.type"
                :size="15"
              />
              <select
                :aria-label="t('explorer.database')"
                :disabled="!explorerDatabase"
                :value="explorerDatabase?.id ?? ''"
                :title="explorerDatabase?.name"
                @change="explorerId = $event.target.value"
              >
                <option
                  v-if="!explorerDatabase"
                  value=""
                >
                  {{ t('status.noConnection') }}
                </option>
                <option
                  v-for="db in explorerOptions"
                  :key="db.id"
                  :value="db.id"
                >
                  {{ db.name }}
                </option>
              </select>
            </label>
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
            <ExplorerActions
              v-if="explorerDatabase?.type === 'oracle'"
              :key="explorerDatabase.id"
              :tree="explorerTree"
              :states="explorerStates"
              :blocked="explorerBlocked"
              :separate-packages="settings?.separatePackages ?? true"
              @refresh="refreshAfterAction"
              @error="schemaError"
            />
            <div
              ref="explorerTree"
              :key="'tree-' + explorerDatabase?.id"
              class="database-tree"
              @keydown="copyExplorerSelection($event, notify)"
              @copy="copyExplorerSelection($event, notify)"
            >
              <ExplorerSchemas
                v-if="explorerDatabase"
                :states="explorerStates"
                :separate-packages="settings?.separatePackages ?? true"
                :database-type="explorerDatabase.type"
                :search="objectSearch"
                :selected="
                  explorerStates.includes(activeState) ? selectedObject : null
                "
                :blocked="explorerBlocked"
                @select="openFromExplorer"
                @retry="refreshObjects"
                @error="schemaError"
              />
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
            v-model:projects="projects"
            :active-project="projectId"
            @files="browseFiles"
            @reopen="reopenProject"
            :groups="connectionGroups"
            :states="databases"
            :connecting="connecting"
            :active-id="active?.id"
            @activate="requestConnect"
            @connect="connectOnly"
            @disconnect="disconnect"
            @notify="notify"
          />
        </template>
      </SidebarPanes>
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
              : tab.tests
                ? t('ut.title')
                : tab.compare
                  ? t('compare.title')
                  : tab.monitor
                    ? t('monitor.title')
                    : selectedObject
                      ? objectName
                      : t('editor.title')
          }}</strong>
        </div>
        <div class="topbar-right">
          <div class="preference-controls">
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
                <option
                  v-for="palette in syntaxPalettes"
                  :key="palette.id"
                  :value="palette.id"
                >
                  {{ paletteName(palette) }}
                </option>
              </select>
            </label>
            <label class="theme-picker">
              <Icon
                :name="theme === 'dark' ? 'Moon' : 'Sun'"
                :size="17"
              />
              <select
                v-model="selectedTheme"
                class="theme-menu"
                :aria-label="t('display.theme')"
                :title="t('display.theme') + ' – ' + themeName(activeTheme)"
              >
                <option
                  v-for="item in themes"
                  :key="item.id"
                  :value="item.id"
                  :style="themeSwatch(item)"
                >
                  {{ themeOptionName(item) }}
                </option>
              </select>
            </label>
            <label
              class="language-control"
              :title="t('settings.language')"
              ><Icon
                name="Globe"
                :size="17"
              /><select
                v-model="locale"
                :aria-label="t('settings.language')"
              >
                <option value="cs">{{ t('settings.czechName') }}</option>
                <option value="en">{{ t('settings.englishName') }}</option>
              </select>
            </label>
          </div>
          <span
            v-if="!online"
            class="offline-tag"
            ><Icon
              name="WifiOff"
              :size="13"
            />{{ t('common.offline') }}</span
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
                ><span v-if="item.status === 'success' && item.rowCount != null"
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
        <WorkspaceTabs
          :projects="visibleProjects"
          :project-id="projectId"
          :groups="groups"
          :group="group"
          :tab="tab"
          @reorder="reorderDocuments"
          @project="selectProject"
          @group="selectGroup"
          @select="selectTab"
          @close="closeTab"
          @close-project="closeProject"
          @close-group="closeGroup"
          @new="newQuery"
          @monitor="querySession && openMonitor(queryProfile)"
          @tests="querySession && openTests(queryProfile)"
          @compare="querySession && openComparison(queryProfile)"
        />
        <div
          v-if="tab.empty || tab.fileError"
          class="result-empty panel"
        >
          <Icon
            name="FolderOpen"
            :size="28"
          />
          <p v-if="tab.empty && projectId && !groups.length">
            {{ t('workspace.empty') }}
          </p>
          <p v-else>
            {{ t(tab.fileError ? 'workspace.loadFailed' : 'workspace.closed') }}
          </p>
          <code v-if="tab.fileError">{{ tab.file }}</code>
          <button
            class="button secondary"
            @click="newQuery"
          >
            <Icon
              name="Plus"
              :size="15"
            />{{ t('editor.newQuery') }}
          </button>
        </div>

        <SessionBrowser
          v-else-if="tab.monitor && querySession"
          :key="tab.id"
          :settings="tab.monitor"
          :state="queryState"
          :states="databaseStates"
          :blocked="queryBlocked"
          @expired="activityClosed"
          @notify="notify"
        />
        <section
          v-else-if="selectedObject"
          :key="tab.id"
          class="object-panel panel"
        >
          <div class="object-title">
            <h1>{{ objectName }}<span class="heading-dot">.</span></h1>
            <span>{{ objectSubtitle }}</span>
          </div>
          <header class="panel-tabs">
            <button
              v-if="!propertiesOnly && selectedObject.type !== 'PUBLIC SYNONYM'"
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
                :name="propertiesOnly ? 'Table2' : 'Code2'"
                :size="15"
              />{{
                propertiesOnly
                  ? t('explorer.properties')
                  : t('explorer.definition')
              }}</button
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
              />{{ t('explorer.showData') }}
            </button>
          </header>
          <DefinitionSettings
            v-if="objectView === 'definition'"
            :model-value="
              objectDetails.pendingOptions ??
              objectDetails.settings ??
              definitionSettings
            "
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
          <dl
            v-else-if="objectDetails.properties"
            class="object-properties"
          >
            <template
              v-for="(value, key) in objectDetails.properties"
              :key="key"
            >
              <dt>{{ t(`property.${key}`) }}</dt>
              <dd>{{ value ?? '—' }}</dd>
            </template>
          </dl>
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
          v-else-if="!tab.compare && !tab.tests"
          ref="queryArea"
          class="query-workspace"
        >
          <section
            class="editor-panel panel"
            :style="{ height: editorHeight + 'px' }"
          >
            <div class="worksheet-binding">
              <template v-if="tab.connectionId">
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
                  :disabled="queryBlocked || !!connecting"
                  @click="disconnect(tab.connectionId)"
                >
                  <Icon
                    name="Unplug"
                    :size="13"
                  />
                </button>
                <button
                  v-if="!querySession"
                  class="icon-button worksheet-connect"
                  :title="t('connections.reconnectShort')"
                  :aria-label="t('connections.reconnectShort')"
                  :disabled="!!connecting"
                  @click="reconnectWorksheet"
                >
                  <Icon
                    name="Plug"
                    :size="14"
                  />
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
                  />{{ t('editor.cancel') }}
                </button>
                <EditorSwitch
                  v-model="tab.stopOnError"
                  class="stop-on-error"
                  :label="t('editor.stopOnError')"
                  :disabled="busy"
                />
                <EditorSwitch
                  v-if="tab.databaseType === 'oracle'"
                  class="server-output"
                  :model-value="tab.serverOutput"
                  :label="t('editor.serverOutput')"
                  :hint="t('editor.outputHint')"
                  :disabled="busy"
                  @update:model-value="changeServerOutput"
                />
                <div class="transaction-controls">
                  <label>
                    <input
                      type="checkbox"
                      :checked="autoCommit"
                      :disabled="!writable || busy"
                      @change="changeAutoCommit"
                    />
                    {{ t('connection.autoCommit') }}
                  </label>
                  <button
                    class="icon-button commit"
                    title="Commit"
                    aria-label="Commit"
                    :disabled="transactionDisabled"
                    @click="finishTransaction('COMMIT')"
                  >
                    <Icon
                      name="CircleCheck"
                      :size="17"
                    />
                  </button>
                  <button
                    class="icon-button rollback"
                    title="Rollback"
                    aria-label="Rollback"
                    :disabled="transactionDisabled"
                    @click="finishTransaction('ROLLBACK')"
                  >
                    <Icon
                      name="Undo2"
                      :size="17"
                    />
                  </button>
                </div>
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
                  :title="
                    !autoCommit
                      ? t('connection.manualHelp')
                      : t('connection.writeWarning')
                  "
                  >{{
                    t(!autoCommit ? 'editor.manualCommit' : 'editor.autoCommit')
                  }}</span
                >
              </div>
            </div>
            <SqlEditor
              :key="tab.id"
              ref="editor"
              :model-value="tab.sql"
              :database-type="tab.databaseType"
              :marks="tab.marks"
              :show-line-numbers="settings?.showLineNumbers ?? true"
              :viewport="tab.viewport"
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
              <button
                v-if="tab.serverOutput"
                class="output-tab"
                :class="{ active: resultView === 'output' }"
                @click="resultView = 'output'"
              >
                {{ t('results.dbmsOutput') }}
                <span v-if="tab.dbmsOutput.lines.length">{{
                  tab.dbmsOutput.lines.length
                }}</span>
                <span
                  v-if="tab.dbmsOutput.error || tab.dbmsOutput.truncated"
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
              :grid="settings?.grid"
              :load-all="loadExportRows"
              :export-blocked="databaseBusy || exploring"
              :loading="busy || initializing"
            />
            <DbmsOutput
              v-else-if="resultView === 'output'"
              :output="tab.dbmsOutput"
              :busy="busy"
              @clear="tab.dbmsOutput = emptyOutput()"
              @notify="notify"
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
                    >{{ item.duration }} ms<template
                      v-if="item.error || item.rowCount != null"
                    >
                      <span class="dot-separator">·</span
                      >{{
                        item.error
                          ? messageText(item.error)
                          : t('results.rowCount', { count: item.rowCount })
                      }}</template
                    ></span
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
      <UnitTests
        v-for="doc in testTabs"
        :key="doc.id"
        v-show="tab === doc && !showHistory"
        :settings="doc.tests"
        :state="databases.get(doc.connectionId)"
        :blocked="isQueryBusy(doc.connectionId)"
        @expired="activityClosed"
      />
      <SchemaCompare
        v-for="doc in comparisons"
        :key="doc.id"
        v-show="tab === doc && !showHistory"
        :active="tab === doc && !showHistory"
        :settings="doc.compare"
        :engine="doc.databaseType"
        :states="databaseStates"
        :busy="isQueryBusy"
        @expired="activityClosed"
      />
      <div
        v-for="state in databaseStates"
        :key="state.profile.id"
        v-show="activityState === state"
        class="database-activity"
      >
        <QueryActivity
          :session-id="state.sessionId"
          :database-type="state.profile.type"
          :connection-name="projectAccountLabel(state.profile)"
          :show-connection="activeState !== state"
          :paused="activityState !== state"
          @closed="activityClosed"
        />
      </div>
      <QueryActivity
        v-if="!activityState"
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
          <span class="status-brand">SQLDB</span>
          <span class="status-version">{{ version }}</span>
        </div>
      </footer>
    </main>
    <AppSettings
      v-if="settingsOpen"
      v-model="settings"
      :load-error="settingsError"
      @retry="loadSettings"
      @close="settingsOpen = false"
    />
    <ConnectionModal
      v-if="modalOpen"
      :profile="editProfile"
      :database="editDatabase"
      :mode="hierarchyMode"
      :categories="settings?.databaseCategories"
      :folders="folders"
      :default-group-id="newDatabaseGroupId"
      :delete-entry="deleteEntry"
      @close="modalOpen = false"
      @saved="hierarchySaved"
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
        <p><kbd>Ctrl + D</kbd> {{ t('help.outputLine') }}</p>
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
            toast.key === 'hierarchy.connectFailure' ||
            toast.key === 'explorer.copyUnavailable' ||
            toast.key === 'monitor.formatError'
              ? 'CircleAlert'
              : 'CircleCheck'
          "
          :size="17"
        />{{ t(toast.key, toast.params) }}
      </div></Transition
    >
  </div>
</template>
