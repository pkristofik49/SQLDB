const current = `SELECT sql_id, sql_fulltext AS statement_text,
  executions, elapsed_time, cpu_time, buffer_gets, disk_reads,
  rows_processed, version_count, first_load_time,
  TO_CHAR(last_active_time, 'YYYY-MM-DD HH24:MI:SS') AS last_active_time
FROM v$sqlarea
WHERE sql_id = :1`;

export async function oracleSqlStats(sqlId, records, version) {
  let sql = current;
  if (version >= 1_200_000_000)
    sql += "\n  AND con_id = TO_NUMBER(SYS_CONTEXT('USERENV', 'CON_ID'))";
  return { rows: await records(sql, [sqlId], 1) };
}
