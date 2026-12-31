export async function listOracleObjects(records, schema, type) {
  const pageSize = 2000;
  const objects = [];
  const binds = [];
  const owner =
    schema == null
      ? "SYS_CONTEXT('USERENV','CURRENT_SCHEMA')"
      : `:${binds.push(schema)}`;
  const filter = type ? ` AND object_type=:${binds.push(type)}` : '';
  const start = binds.length + 1;
  for (let offset = 0; ; offset += pageSize) {
    // ROW_NUMBER also works with older databases supported by Thick mode.
    // Array binds follow occurrence order, even with numeric placeholders.
    const page = await records(
      [
        'SELECT "schema", "name", "type",',
        '  CASE WHEN "type"=\'INDEX\' THEN',
        '    (SELECT i.status FROM all_indexes i',
        '     WHERE i.owner=o."schema" AND i.index_name=o."name")',
        '  WHEN status <> \'VALID\' OR "type" IN (',
        "    'VIEW','MATERIALIZED VIEW','TRIGGER','SYNONYM','PACKAGE',",
        "    'PACKAGE BODY','PROCEDURE','FUNCTION','TYPE','TYPE BODY',",
        "    'JAVA SOURCE','JAVA CLASS','LIBRARY') THEN status",
        '  END AS "status",',
        '  CASE WHEN "type"=\'TRIGGER\' THEN',
        '    (SELECT t.status FROM all_triggers t',
        '     WHERE t.owner=o."schema" AND t.trigger_name=o."name")',
        '  END AS "activation" FROM (',
        '      SELECT owner AS "schema", object_name AS "name", ' +
          'object_type AS "type", status,',
        '        ROW_NUMBER() OVER (ORDER BY object_type, object_name) ' +
          'AS catalog_row',
        '      FROM all_objects',
        `      WHERE owner=${owner}${filter} AND subobject_name IS NULL`,
        `  ) o WHERE catalog_row > :${start} AND catalog_row <= :${start + 1}`,
        '    ORDER BY catalog_row',
      ].join('\n'),
      [...binds, offset, offset + pageSize],
      pageSize,
    );
    objects.push(...page);
    if (page.length < pageSize) return objects;
  }
}

// Read the keys for one owner in a single transaction. A constraint can
// supply the generated name even when the index inherited it.
export async function systemIndexKeys(records, schema) {
  const rows = await records(
    [
      'SELECT i.index_name, i.table_owner, i.table_name, i.index_type,',
      '       i.uniqueness, i.partitioned, i.visibility,',
      '       c.column_position, c.column_name, c.descend,',
      '       e.column_expression, l.column_name AS lob_column',
      'FROM all_indexes i',
      'LEFT JOIN all_ind_columns c ON c.index_owner=i.owner',
      ' AND c.index_name=i.index_name',
      'LEFT JOIN all_ind_expressions e ON e.index_owner=i.owner',
      ' AND e.index_name=i.index_name AND e.column_position=c.column_position',
      "LEFT JOIN all_lobs l ON i.index_type='LOB' AND l.owner=i.owner",
      ' AND l.index_name=i.index_name',
      "WHERE i.owner=:1 AND SUBSTR(i.index_name,1,4)='SYS_'",
      " AND (i.generated='Y' OR EXISTS (",
      '   SELECT 1 FROM all_constraints ac WHERE ac.index_owner=i.owner',
      '   AND ac.index_name=i.index_name AND ac.constraint_name=i.index_name',
      "   AND ac.generated='GENERATED NAME'))",
      'ORDER BY i.index_name, c.column_position',
    ].join('\n'),
    [schema],
    Infinity,
  );
  const indexes = new Map();
  for (const row of rows) {
    const name = row.index_name;
    if (!indexes.has(name))
      indexes.set(name, {
        name,
        owner: row.table_owner,
        table: row.table_name,
        kind: row.index_type,
        unique: row.uniqueness,
        partitioned: row.partitioned,
        visibility: row.visibility,
        columns: [],
      });
    const index = indexes.get(name);
    if (row.lob_column) {
      index.columns = [[row.lob_column, null, null]];
    } else if (row.column_name || row.column_expression) {
      index.columns.push([
        row.column_expression ? null : row.column_name,
        row.column_expression ?? null,
        row.descend,
      ]);
    }
  }
  return [...indexes.values()];
}

export async function oracleObjectExists(records, object) {
  const rows = await records(
    `SELECT 1 AS found FROM all_objects
    WHERE owner=:1 AND object_name=:2 AND object_type=:3
      AND subobject_name IS NULL AND ROWNUM=1`,
    [object.schema, object.name, object.type],
    1,
  );
  return rows.length > 0;
}
