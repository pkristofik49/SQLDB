// Resolve the PK in the original worksheet, including its current schema.
export async function exportKey(records, type, { name, schema }) {
  if (type === 'sqlite') {
    const rows = await records(
      'SELECT name FROM pragma_table_info(?, ?) WHERE pk>0 ORDER BY pk',
      [name, schema || null],
    );
    return rows.map((row) => row.name);
  }
  if (type === 'postgres') {
    const rows = await records(
      [
        'SELECT a.attname AS name FROM pg_catalog.pg_index i',
        'JOIN pg_catalog.pg_attribute a ON a.attrelid=i.indrelid',
        'JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(num,pos)',
        'ON k.num=a.attnum AND k.pos<=i.indnkeyatts',
        'WHERE i.indisprimary AND i.indrelid=to_regclass(',
        "concat(quote_ident($1::text)||'.',quote_ident($2::text)))",
        'ORDER BY k.pos',
      ].join('\n'),
      [schema || null, name],
    );
    return rows.map((row) => row.name);
  }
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
