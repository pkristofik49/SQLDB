import { query, fetchSessions, invalid } from '../monitor-query.js';
const pgSession = `s.datname, s.client_addr, s.client_port, s.backend_start,
  s.xact_start, s.query_start, s.state_change, s.wait_event_type,
  s.wait_event, s.backend_type, s.backend_xid`;
const pgLocks = [
  `l.locktype, l.mode, l.granted, l.database AS database_oid,
   l.relation AS relation_oid, l.page, l.tuple, l.transactionid,
   l.virtualtransaction`,
  'JOIN pg_catalog.pg_locks l ON l.pid = s.pid',
];
const pgWaits = `s.wait_event_type, s.wait_event,
  pg_catalog.pg_blocking_pids(s.pid) AS blocking_pids`;
const postgres = {
  sessions: [pgSession],
  locks: pgLocks,
  waits: [pgWaits, '', 's.wait_event IS NOT NULL'],
};
const pgDetails = {
  sessions: [
    `s.usename AS username, s.pid, s.application_name,
    s.state, ${pgSession}`,
  ],
  locks: pgLocks,
  waits: [pgWaits],
  process: [pgSession],
  statement: ["s.query AS statement_text, s.state = 'active' AS running"],
};

export function monitorQuery(request) {
  return query(
    request,
    postgres,
    pgDetails,
    ({ view, session, fields, where }) => {
      const serial = 'EXTRACT(EPOCH FROM s.backend_start)::text';
      if (session) {
        if (
          typeof session.serial_no !== 'string' ||
          !/^\d{1,15}(?:\.\d{1,6})?$/.test(session.serial_no)
        )
          invalid();
        where = `s.pid = $1 AND ${serial} = $2`;
      } else {
        fields.unshift(`s.usename AS username, s.pid AS sid,
      ${serial} AS serial_no, s.state AS status,
      s.application_name AS program`);
        if (view !== 'sessions') fields.push('s.datname');
      }
      return {
        where,
        from: 'FROM pg_catalog.pg_stat_activity s',
        order: 'ORDER BY s.pid',
      };
    },
  );
}
export async function browseSessions(request, records) {
  return fetchSessions(records, monitorQuery(request));
}
