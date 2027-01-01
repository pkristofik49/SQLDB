const quote = (name) => `"${name.replaceAll('"', '""')}"`;
export async function tableTriggers(records, object) {
  const binds = [object.schema, object.name];
  return records(
    [
      'SELECT owner AS "schema", trigger_name AS "name", status, ' +
        'trigger_type AS timing, triggering_event AS "event"',
      '    FROM all_triggers WHERE table_owner=:1 AND table_name=:2 ' +
        "AND base_object_type='TABLE' ORDER BY owner,trigger_name",
    ].join('\n'),
    binds,
  );
}
export async function tableIndexes(records, object) {
  const binds = [object.schema, object.name];
  const rows = await records(
    [
      'SELECT i.owner AS "schema", i.index_name AS "name", ' +
        'i.index_type AS kind, i.uniqueness, i.status,',
      '      (SELECT COUNT(*) FROM all_constraints ac WHERE ' +
        'ac.owner=i.table_owner AND ac.table_name=i.table_name',
      '        AND ac.index_owner=i.owner AND ' +
        "ac.index_name=i.index_name AND ac.constraint_type='P') AS " +
        '"primaryKey"',
      '      FROM all_indexes i WHERE i.table_owner=:1 AND ' +
        'i.table_name=:2 ORDER BY i.owner,i.index_name',
    ].join('\n'),
    binds,
  );
  if (!rows.length) return [];
  const columns = await records(
    [
      'SELECT c.index_owner, c.index_name, c.column_name, c.descend, ' +
        'e.column_expression AS expression',
      '      FROM all_ind_columns c LEFT JOIN all_ind_expressions e ' +
        'ON e.index_owner=c.index_owner AND e.index_name=c.index_name ' +
        'AND e.column_position=c.column_position',
      '      WHERE c.table_owner=:1 AND c.table_name=:2 ORDER BY ' +
        'c.index_owner,c.index_name,c.column_position',
    ].join('\n'),
    binds,
  );
  const grouped = new Map();
  for (const column of columns) {
    const key = JSON.stringify([column.index_owner, column.index_name]);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped
      .get(key)
      .push(
        '' +
          (column.expression ||
            (column.column_name != null
              ? quote(column.column_name)
              : '(expression)')) +
          (column.descend === 'DESC' ? ' DESC' : ''),
      );
  }
  return rows.map((row) => ({
    ...row,
    unique: row.uniqueness === 'UNIQUE',
    primaryKey: !!row.primarykey,
    columns: grouped.get(JSON.stringify([row.schema, row.name])) ?? [],
  }));
}
