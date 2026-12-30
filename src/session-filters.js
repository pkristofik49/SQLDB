function databaseKey(profile) {
  return profile.databaseId || profile.id;
}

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

export function connectedSessionFilter(
  current,
  states,
  { connectedUsers, connectedSchemas },
) {
  if (!connectedUsers && !connectedSchemas) return null;
  const names = new Set();
  const oracle = current.type === 'oracle';
  for (const { profile, sessionId } of states) {
    if (!sessionId || profile.type !== current.type) continue;
    if (databaseKey(profile) !== databaseKey(current)) continue;
    const name = oracle
      ? oracleName(profile.proxySchema || profile.username)
      : profile.username;
    if (name) names.add(name);
  }
  if (oracle) {
    return (row) =>
      (!connectedUsers || names.has(oracleName(row.username))) &&
      (!connectedSchemas || names.has(oracleName(row.schemaname)));
  }
  return (row) => row.datname === current.database && names.has(row.username);
}
