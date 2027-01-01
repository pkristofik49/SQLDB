const quote = (name) => `"${name.replaceAll('"', '""')}"`;
export async function tableTriggers(records, object) {
  return (
    await records(
      'SELECT name FROM sqlite_schema WHERE ' +
        "type='trigger' AND tbl_name=? ORDER BY " +
        'name',
      [object.name],
    )
  ).map((row) => ({ ...row, schema: object.schema, status: 'ENABLED' }));
}
export async function tableIndexes(records, object) {
  const rows = await records(
    'SELECT name, "unique", origin, partial FROM ' +
      'pragma_index_list(?) ORDER BY ' +
      'name',
    [object.name],
  );
  if (!rows.length) return [];
  const columns = await records(
    [
      'SELECT il.name AS index_name, ix.name AS column_name, ix.cid, ' +
        'ix.desc',
      '    FROM pragma_index_list(?) il JOIN ' +
        'pragma_index_xinfo(il.name) ix WHERE ix.key=1 ORDER BY ' +
        'il.name,ix.seqno',
    ].join('\n'),
    [object.name],
  );
  return rows.map((row) => ({
    ...row,
    schema: object.schema,
    unique: !!row.unique,
    primaryKey: row.origin === 'pk',
    kind: row.partial ? 'PARTIAL' : 'INDEX',
    status: 'VALID',
    canOpenDefinition: row.origin === 'c',
    columns: columns
      .filter((column) => column.index_name === row.name)
      .map(
        (column) =>
          '' +
          (column.column_name != null
            ? quote(column.column_name)
            : column.cid === -1
              ? 'rowid'
              : '(expression)') +
          (column.desc ? ' DESC' : ''),
      ),
  }));
}
