function databaseKey(profile) {
  return profile.databaseId || profile.id;
}

function oracleName(value) {
  return value?.trim().toUpperCase();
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
