// Resolve the PK in the original worksheet, including its current schema.
export async function exportKey(records, { name, schema }) {
  const rows = await records(
    [
      'SELECT c.column_name AS "name" FROM all_constraints p',
      'JOIN all_cons_columns c ON c.owner=p.owner',
      'AND c.constraint_name=p.constraint_name AND c.table_name=p.table_name',
      "WHERE p.constraint_type='P' AND p.status='ENABLED'",
      "AND p.owner=NVL(:1,SYS_CONTEXT('USERENV','CURRENT_SCHEMA'))",
      'AND p.table_name=:2 ORDER BY c.position',
    ].join('\n'),
    [schema || null, name],
  );
  return rows.map((row) => row.name);
}
