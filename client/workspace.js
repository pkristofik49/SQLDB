import {
  connectionIdentity,
  databaseNames,
  capabilities,
} from '../shared/database-engines.js';
import { emptyOutput } from '../shared/oracle/dbms-output.js';

export function connectionTarget(profile) {
  return JSON.stringify([
    profile.type,
    profile.host ?? '',
    profile.port ?? '',
    profile.database ?? '',
    profile.username ?? '',
    profile.filename ?? '',
    !!profile.ssl,
    ...(profile.proxySchema ? [profile.proxySchema, profile.parentUserId] : []),
    ...connectionIdentity(profile),
  ]);
}

export function bindWorksheet(tab, profile) {
  const target = connectionTarget(profile);
  if (
    tab.connectionId &&
    (tab.connectionId !== profile.id || tab.target !== target)
  ) {
    throw new Error('A worksheet cannot be moved to another database.');
  }
  Object.assign(tab, {
    connectionId: profile.id,
    connectionName: profile.name,
    databaseType: profile.type,
    target,
  });
}

export function worksheetConnection(tab, databases) {
  const state = databases.get(tab.connectionId);
  return state && connectionTarget(state.profile) === tab.target ? state : null;
}

export function createWorksheet(id, sql, projectId = '') {
  return {
    id,
    projectId,
    sql: sql.replace(/\r\n?/g, '\n'),
    connectionId: null,
    target: '',
    connectionName: '',
    databaseType: '',
    result: null,
    resultView: 'results',
    viewport: {},
    error: '',
    execution: null,
    stopOnError: true,
    serverOutput: false,
    dbmsOutput: emptyOutput(),
    autoCommit: null,
    readOnly: false,
    transactionActive: false,
    marks: {},
    breakpoints: new Set(),
    paused: null,
    batchCursor: null,
  };
}

export function restoreWorksheets(saved, defaultSql) {
  if (Array.isArray(saved) && !saved.length) return [];
  const values = Array.isArray(saved) && saved.length <= 20 ? saved : [];
  const validIds =
    values.every(
      (doc) => Number.isInteger(doc?.id) && doc.id > 0 && doc.id < 2 ** 31,
    ) && new Set(values.map((doc) => doc.id)).size === values.length;
  const tabs = values
    .filter((tab) => typeof tab?.sql === 'string')
    .map((tab, index) => ({
      ...createWorksheet(
        validIds ? tab.id : index + 1,
        tab.sql,
        typeof tab.projectId === 'string' ? tab.projectId.slice(0, 200) : '',
      ),
      stopOnError: tab.stopOnError !== false,
      readOnly: tab.readOnly === true,
      serverOutput:
        !!capabilities[tab.databaseType]?.dbmsOutput &&
        tab.serverOutput === true,
      file: tab.file,
      fileName: typeof tab.fileName === 'string' ? tab.fileName : undefined,
      customName: tab.customName === true,
      fromExplorer: tab.fromExplorer === true,
      fileReadOnly: tab.fileReadOnly === true,
      filePath: tab.filePath,
      revision: tab.revision,
      pending: tab.pending,
      fileError: tab.fileError,
      connectionId:
        typeof tab.connectionId === 'string'
          ? tab.connectionId.slice(0, 200)
          : null,
      target: typeof tab.target === 'string' ? tab.target.slice(0, 8000) : '',
      connectionName:
        typeof tab.connectionName === 'string'
          ? tab.connectionName.slice(0, 80)
          : '',
      databaseType: Object.hasOwn(databaseNames, tab.databaseType)
        ? tab.databaseType
        : '',
    }));
  return tabs.length ? tabs : [createWorksheet(1, defaultSql)];
}

export function saveWorksheets(tabs) {
  return tabs
    .filter((tab) => typeof tab.sql === 'string')
    .map((tab) => ({
      id: tab.id,
      projectId: tab.projectId,
      fileName: tab.fileName,
      customName: tab.customName,
      fromExplorer: tab.fromExplorer,
      fileReadOnly: tab.fileReadOnly,
      ...(tab.file && (tab.revision || (tab.sql.trim() && !tab.noBackup))
        ? { file: tab.file, revision: tab.revision }
        : { sql: tab.sql }),
      stopOnError: tab.stopOnError,
      readOnly: tab.readOnly,
      serverOutput: tab.serverOutput,
      connectionId: tab.connectionId,
      target: tab.target,
      connectionName: tab.connectionName,
      databaseType: tab.databaseType,
    }));
}
