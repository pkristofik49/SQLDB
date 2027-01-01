function oracleName(value) {
  return value?.trim().toUpperCase();
}

// Exact account names for older databases and users absent from ALL_USERS.
const legacyOracleAccounts = new Set([
  'ANONYMOUS',
  'APEX_PUBLIC_USER',
  'APPQOSSYS',
  'AUDSYS',
  'CTXSYS',
  'DBSNMP',
  'DIP',
  'DMSYS',
  'DVF',
  'DVSYS',
  'EXFSYS',
  'FLOWS_FILES',
  'GSMADMIN_INTERNAL',
  'GSMCATUSER',
  'GSMUSER',
  'LBACSYS',
  'MDDATA',
  'MDSYS',
  'MGMT_VIEW',
  'OJVMSYS',
  'OLAPSYS',
  'ORACLE_OCM',
  'ORDDATA',
  'ORDPLUGINS',
  'ORDSYS',
  'OUTLN',
  'OWBSYS',
  'OWBSYS_AUDIT',
  'REMOTE_SCHEDULER_AGENT',
  'SI_INFORMTN_SCHEMA',
  'SPATIAL_CSW_ADMIN_USR',
  'SPATIAL_WFS_ADMIN_USR',
  'SYSBACKUP',
  'SYSDG',
  'SYSKM',
  'SYSMAN',
  'SYSRAC',
  'WMSYS',
  'XDB',
  'XS$NULL',
]);

export function isOracleInternal({ type, username, oracle_maintained }) {
  const login = oracleName(username);
  if (oracleName(type) !== 'USER' || !login) return true;
  if (login === 'SYS' || login === 'SYSTEM') return true;
  const maintained = oracleName(oracle_maintained);
  return maintained ? maintained === 'Y' : legacyOracleAccounts.has(login);
}
export const groupOptions = ['program', 'username', 'schemaname'];
export const views = ['sessions', 'locks', 'undo', 'waits'];
export const details = [
  'sessions',
  'process',
  'io',
  'waits',
  'statement',
  'plan',
  'previous',
  'cursors',
  'access',
  'locks',
  'undo',
  'longops',
  'statistics',
];
export const sidLabel = 'SID';
export const hiddenColumns = [];
export const login = (profile) =>
  oracleName(profile.proxySchema || profile.username);
export function filter(names, current, connectedBy) {
  const key = connectedBy === 'schemas' ? 'schemaname' : 'username';
  return (row) => names.has(oracleName(row[key]));
}
export const connectedBy = 'schemas';
export function killCommand({ sid, serial_no }) {
  return `exec db_kill_session(${sid},${serial_no});`;
}
