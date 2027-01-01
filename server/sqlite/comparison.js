export async function compareSources(
  records,
  schema,
  type,
  names,
  unavailable,
) {
  const slots = names.map(() => '?').join(',');
  const rows = await records(
    'SELECT name, sql FROM sqlite_schema WHERE upper(type)=? ' +
      'AND name IN (' +
      slots +
      ')',
    [type, ...names],
  );
  const sql = new Map(rows.map((row) => [row.name, row.sql]));
  return names.map((name) =>
    sql.get(name) ? { definition: sql.get(name) } : unavailable(),
  );
}
