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
        'SELECT "schema", "name", "type" FROM (',
        '      SELECT owner AS "schema", object_name AS "name", ' +
          'object_type AS "type",',
        '        ROW_NUMBER() OVER (ORDER BY object_type, object_name) ' +
          'AS catalog_row',
        '      FROM all_objects',
        `      WHERE owner=${owner}${filter} AND subobject_name IS NULL`,
        `    ) WHERE catalog_row > :${start} AND catalog_row <= :${start + 1}` +
          ' ORDER BY catalog_row',
      ].join('\n'),
      [...binds, offset, offset + pageSize],
      pageSize,
    );
    objects.push(...page);
    if (page.length < pageSize) return objects;
  }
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
