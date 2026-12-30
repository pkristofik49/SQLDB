// The cache and AWR have different lifetimes. Never combine their totals.
const current = `SELECT sql_id, sql_fulltext AS statement_text,
  executions, elapsed_time, cpu_time, buffer_gets, disk_reads,
  rows_processed, version_count, first_load_time,
  TO_CHAR(last_active_time, 'YYYY-MM-DD HH24:MI:SS') AS last_active_time
FROM v$sqlarea
WHERE sql_id = :1`;

// Count only complete intervals. Snapshots can skip SQL or be absent.
const history = `SELECT
  TO_CHAR(MIN(s.begin_interval_time), 'YYYY-MM-DD HH24:MI:SS') AS first_time,
  TO_CHAR(MAX(s.end_interval_time), 'YYYY-MM-DD HH24:MI:SS') AS last_time,
  COUNT(DISTINCT h.snap_id) AS snapshots,
  SUM(h.executions_delta) AS executions,
  SUM(h.elapsed_time_delta) AS elapsed_time,
  SUM(h.cpu_time_delta) AS cpu_time,
  SUM(h.buffer_gets_delta) AS buffer_gets,
  SUM(h.disk_reads_delta) AS disk_reads,
  SUM(h.rows_processed_delta) AS rows_processed
FROM dba_hist_sqlstat h
JOIN dba_hist_snapshot s ON s.snap_id = h.snap_id
  AND s.dbid = h.dbid AND s.instance_number = h.instance_number
WHERE h.sql_id = :1
  AND h.dbid = (SELECT dbid FROM v$database)
  AND h.instance_number = TO_NUMBER(SYS_CONTEXT('USERENV', 'INSTANCE'))
  AND s.begin_interval_time >=
      CAST(SYSTIMESTAMP AS TIMESTAMP) - INTERVAL '1' DAY
  AND s.end_interval_time <= CAST(SYSTIMESTAMP AS TIMESTAMP)`;

export async function oracleSqlStats({ view, sqlId }, records, version) {
  const historical = view === 'sqlHistory';
  let sql = historical ? history : current;
  if (version >= 1_200_000_000) {
    const container = "con_id = TO_NUMBER(SYS_CONTEXT('USERENV', 'CON_ID'))";
    sql += '\n  AND ' + (historical ? 'h.' : '') + container;
  }
  if (historical) sql += '\nHAVING COUNT(*) > 0';
  return { rows: await records(sql, [sqlId], 1) };
}
