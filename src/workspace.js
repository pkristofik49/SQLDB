import { oracleTnsIdentity } from '../shared/oracle-settings.js';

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
    ...oracleTnsIdentity(profile),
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

export function restoreWorksheets(saved, defaultSql) {
  const values = Array.isArray(saved) && saved.length <= 20 ? saved : [];
  const tabs = values
    .filter((tab) => typeof tab?.sql === 'string')
    .map((tab, index) => ({
      id: index + 1,
      sql: tab.sql.slice(0, 200000),
      connectionId:
        typeof tab.connectionId === 'string'
          ? tab.connectionId.slice(0, 200)
          : null,
      target: typeof tab.target === 'string' ? tab.target.slice(0, 8000) : '',
      connectionName:
        typeof tab.connectionName === 'string'
          ? tab.connectionName.slice(0, 80)
          : '',
      databaseType: ['sqlite', 'postgres', 'oracle'].includes(tab.databaseType)
        ? tab.databaseType
        : '',
      result: null,
      error: '',
      execution: null,
    }));
  return tabs.length
    ? tabs
    : [
        {
          id: 1,
          sql: defaultSql,
          connectionId: null,
          target: '',
          connectionName: '',
          databaseType: '',
          result: null,
          error: '',
          execution: null,
        },
      ];
}

export function saveWorksheets(tabs) {
  return tabs.map((tab) => ({
    sql: tab.sql,
    connectionId: tab.connectionId,
    target: tab.target,
    connectionName: tab.connectionName,
    databaseType: tab.databaseType,
  }));
}
