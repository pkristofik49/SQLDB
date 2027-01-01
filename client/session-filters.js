import { adapters } from './adapters.js';
export { isOracleInternal } from './oracle/sessions.js';
function databaseKey(profile) {
  return profile.databaseId || profile.id;
}
export function connectedSessionFilter(
  current,
  states,
  { connectedOnly, connectedBy },
) {
  if (!connectedOnly) return null;
  const names = new Set();
  const policy = adapters[current.type]?.sessions;
  if (!policy?.filter) return null;
  for (const { profile, sessionId } of states) {
    if (!sessionId || profile.type !== current.type) continue;
    if (databaseKey(profile) !== databaseKey(current)) continue;
    const name = policy.login(profile);
    if (name) names.add(name);
  }
  return policy.filter(names, current, connectedBy);
}
