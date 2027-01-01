import { query, fetchSessions, invalid } from '../monitor-query.js';
import { oracleSqlStats } from './sql-stats.js';

// Overview rows always carry the identity of the owning session.
// Detail queries recheck both fields because the database can recycle IDs.
const oracleSession = `s.username, s.sid, s.serial# AS serial_no,
  s.status, s.program, s.machine, s.osuser, s.server, s.terminal,
  s.type, s.sql_id, s.event, s.wait_class, s.blocking_session,
  s.schemaname, s.module, s.action, s.client_identifier,
  s.logon_time, s.last_call_et`;
const oracleLocks = `l.type AS lock_type, l.id1, l.id2, l.lmode,
  l.request, l.ctime, l.block`;
const oracleUndo = `x.xidusn, x.xidslot, x.xidsqn,
  x.used_ublk, x.used_urec, x.start_time`;
const oracleWaits = `s.event, s.wait_class, s.state, s.seconds_in_wait,
  s.blocking_session, s.p1text, s.p1, s.p2text, s.p2, s.p3text, s.p3`;
const locksJoin = 'JOIN v$lock l ON l.sid = s.sid';
const undoJoin = 'JOIN v$transaction x ON x.ses_addr = s.saddr';

const oracle = {
  sessions: [oracleSession],
  locks: [oracleLocks, locksJoin],
  undo: [oracleUndo, undoJoin],
  waits: [oracleWaits, '', "s.state = 'WAITING'"],
};
const oracleDetails = {
  sessions: oracle.sessions,
  locks: oracle.locks,
  undo: oracle.undo,
  waits: [oracleWaits],
  statement: [
    `s.sql_id, q.sql_fulltext AS statement_text`,
    `LEFT JOIN v$sql q ON q.sql_id = s.sql_id
      AND q.child_number = s.sql_child_number
      AND q.address = s.sql_address`,
  ],
  plan: [
    `p.sql_id, p.child_number, p.plan_hash_value, p.id, p.depth,
     p.operation, p.options, p.object_owner, p.object_name,
     p.cost, p.cardinality, p.bytes, p.access_predicates, p.filter_predicates`,
    `JOIN v$sql_plan p ON p.sql_id = s.sql_id
      AND p.child_number = s.sql_child_number
      AND p.address = s.sql_address
      AND p.hash_value = s.sql_hash_value`,
  ],
  previous: [
    's.prev_sql_id AS sql_id, q.sql_fulltext AS statement_text',
    `LEFT JOIN v$sql q ON q.sql_id = s.prev_sql_id
      AND q.child_number = s.prev_child_number
      AND q.address = s.prev_sql_addr`,
  ],
  process: [
    `p.pid, p.spid, p.username, p.program, p.terminal,
     p.pga_used_mem, p.pga_alloc_mem, p.pga_max_mem`,
    'JOIN v$process p ON p.addr = s.paddr',
  ],
  io: [
    `i.block_gets, i.consistent_gets, i.physical_reads,
     i.block_changes, i.consistent_changes`,
    'JOIN v$sess_io i ON i.sid = s.sid',
  ],
  cursors: [
    'c.sql_id, c.cursor_type, c.sql_text, c.last_sql_active_time',
    'JOIN v$open_cursor c ON c.sid = s.sid AND c.saddr = s.saddr',
  ],
  access: [
    'a.owner, a.object AS object_name, a.type AS object_type',
    'JOIN v$access a ON a.sid = s.sid',
  ],
  longops: [
    `o.opname, o.target, o.sofar, o.totalwork, o.units, o.start_time,
     o.elapsed_seconds, o.time_remaining, o.message`,
    `JOIN v$session_longops o
       ON o.sid = s.sid AND o.serial# = s.serial#`,
  ],
  statistics: [
    'n.name, st.value',
    `JOIN v$sesstat st ON st.sid = s.sid
     JOIN v$statname n ON n.statistic# = st.statistic#`,
  ],
};

export function monitorQuery(request, oracleVersion = 0) {
  return query(
    request,
    oracle,
    oracleDetails,
    ({ view, session, fields, where }) => {
      let userJoin = '';
      if (session) {
        if (!Number.isSafeInteger(session.serial_no) || session.serial_no < 0)
          invalid();
        where = 's.sid = :1 AND s.serial# = :2';
      } else {
        // ALL_USERS.ORACLE_MAINTAINED was introduced in 12.1.0.2.
        if (oracleVersion >= 1_201_000_200) {
          fields.push('u.oracle_maintained');
          userJoin = 'LEFT JOIN sys.all_users u ON u.username = s.username';
        }
        if (view !== 'sessions')
          fields.unshift(`s.username, s.sid, s.serial# AS serial_no,
        s.status, s.program, s.type, s.schemaname`);
      }
      return {
        where,
        userJoin,
        from: 'FROM v$session s',
        detailOrder: view === 'plan' && 'ORDER BY p.id',
        order: 'ORDER BY s.sid',
      };
    },
  );
}
export async function browseSessions(request, records, oracleVersion) {
  if (request?.view === 'sqlStats') {
    if (
      typeof request.sqlId !== 'string' ||
      !/^[a-z0-9]{13}$/.test(request.sqlId)
    )
      invalid();
    return oracleSqlStats(request.sqlId, records, oracleVersion);
  }
  return fetchSessions(records, monitorQuery(request, oracleVersion));
}
