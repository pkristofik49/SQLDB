export function createCatalog(records) {
  async function currentSchema() {
    const sql = 'SELECT current_schema() AS schema';
    const [row] = await records(sql, [], 1);
    return row.schema;
  }
  async function schemas(includeCurrent = false) {
    const rows = await records(
      [
        'SELECT nspname AS schema FROM pg_namespace',
        "WHERE nspname NOT IN ('pg_catalog','information_schema')",
        "AND nspname !~ '^pg_'",
        includeCurrent ? '' : 'AND nspname IS DISTINCT FROM current_schema()',
        "AND has_schema_privilege(oid, 'USAGE') ORDER BY nspname",
      ].join('\n'),
      [],
      Infinity,
    );
    return rows.map((row) => row.schema);
  }
  async function objects(schema, type, hidden = []) {
    if (type && hidden.includes(type)) return [];
    const pgFilter = hidden.map((_, i) => '$' + (i + 2)).join(',');
    return records(
      [
        'SELECT * FROM (',
        '      SELECT n.nspname AS schema, c.relname AS name, CASE ' +
          "c.relkind WHEN 'r' THEN 'TABLE' WHEN 'p' THEN 'TABLE' WHEN " +
          "'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' " +
          "THEN 'SEQUENCE' WHEN 'i' THEN 'INDEX' END AS type,",
        "      CASE WHEN c.relkind='i' THEN CASE WHEN i.indisvalid",
        "        THEN 'VALID' ELSE 'INVALID' END",
        "      WHEN c.relkind='m' THEN CASE WHEN c.relispopulated",
        "        THEN 'POPULATED' ELSE 'NOT POPULATED' END END AS status",
        '      FROM pg_class c JOIN pg_namespace n ON ' +
          'n.oid=c.relnamespace',
        '      LEFT JOIN pg_index i ON i.indexrelid=c.oid',
        "      WHERE c.relkind IN ('r','p','v','m','S','i') AND " +
          "n.nspname NOT IN ('pg_catalog','information_schema') AND " +
          "n.nspname NOT LIKE 'pg_toast%'",
        "      UNION ALL SELECT n.nspname, p.proname || '(' || " +
          "pg_get_function_identity_arguments(p.oid) || ')', CASE " +
          "p.prokind WHEN 'p' THEN 'PROCEDURE' ELSE 'FUNCTION' END, NULL",
        '      FROM pg_proc p JOIN pg_namespace n ON ' +
          'n.oid=p.pronamespace WHERE n.nspname NOT IN ' +
          "('pg_catalog','information_schema') AND p.prokind IN ('f','p')",
        "      UNION ALL SELECT n.nspname, t.tgname || ' ON ' || " +
          "c.relname, 'TRIGGER', CASE t.tgenabled",
        "        WHEN 'O' THEN 'ENABLED' WHEN 'D' THEN 'DISABLED'",
        "        WHEN 'R' THEN 'REPLICA' WHEN 'A' THEN 'ALWAYS' END",
        '      FROM pg_trigger t JOIN pg_class c ON ' +
          'c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace ' +
          'WHERE NOT t.tgisinternal AND n.nspname NOT IN ' +
          "('pg_catalog','information_schema')",
        ') catalog WHERE schema=COALESCE($1, current_schema())' +
          (type
            ? ' AND type=$2'
            : pgFilter
              ? ' AND type NOT IN (' + pgFilter + ')'
              : ''),
        'ORDER BY 1,3,2',
      ].join('\n'),
      type ? [schema ?? null, type] : [schema ?? null, ...hidden],
      Infinity,
    );
  }
  return { currentSchema, schemas, objects };
}
