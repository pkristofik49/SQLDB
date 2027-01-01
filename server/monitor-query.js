import { limits } from '../shared/runtime-limits.js';
import { translate } from '../shared/i18n.js';
export function invalid() {
  throw new Error(translate('cs', 'error.monitorRequest'));
}
export function query({ view, session } = {}, views, details, build) {
  const detail = session !== undefined;
  const list = detail ? details : views;
  if (typeof view !== 'string' || !Object.hasOwn(list, view)) invalid();
  const [columns, join = '', filter] = list[view];
  const fields = [columns];
  const binds = [];
  if (detail) {
    if (!Number.isSafeInteger(session?.sid) || session.sid < 1) invalid();
    binds.push(session.sid, session.serial_no);
  }
  const parts = build({ view, session, fields, where: filter });
  const sql = [
    'SELECT ' + fields.join(', '),
    parts.from,
    join,
    parts.userJoin,
    parts.where && 'WHERE ' + parts.where,
    parts.detailOrder,
    !detail && parts.order,
  ]
    .filter(Boolean)
    .join('\n');
  return { sql, binds };
}
export async function fetchSessions(records, { sql, binds }) {
  const limit = limits.monitorRows;
  const rows = await records(sql, binds, limit + 1);
  return { rows: rows.slice(0, limit), truncated: rows.length > limit };
}
