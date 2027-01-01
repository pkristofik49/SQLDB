import { adapterFor } from './adapters.js';
import { invalid } from './monitor-query.js';
export function monitorQuery(engine, request, version) {
  const query = adapterFor(engine).monitorQuery;
  if (!query) invalid();
  return query(request, version);
}
export async function browseSessions(profile, request, records, version) {
  return adapterFor(profile.type).browseSessions(request, records, version);
}
