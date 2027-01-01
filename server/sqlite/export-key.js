// Resolve the PK in the original worksheet, including its current schema.
export async function exportKey(records, { name, schema }) {
  const rows = await records(
    'SELECT name FROM pragma_table_info(?, ?) WHERE pk>0 ORDER BY pk',
    [name, schema || null],
  );
  return rows.map((row) => row.name);
}
