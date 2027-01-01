import { invalid } from '../monitor-query.js';
export async function browseSessions(request, records) {
  if (request?.view !== 'access') invalid();
  return { rows: await records('PRAGMA database_list'), truncated: false };
}
