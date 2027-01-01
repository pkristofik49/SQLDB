export function createCatalog(records) {
  async function currentSchema() {
    return 'main';
  }
  async function schemas(includeCurrent = false) {
    return includeCurrent ? ['main'] : [];
  }
  async function objects(schema, type, hidden = []) {
    if (type && hidden.includes(type)) return [];
    const excluded = hidden.map(() => '?').join(',');
    return records(
      "SELECT 'main' AS schema, name, upper(type) AS type FROM " +
        "sqlite_schema WHERE name NOT LIKE 'sqlite_%'" +
        (type ? ' AND upper(type)=?' : '') +
        (!type && excluded
          ? ' AND upper(type) NOT IN (' + excluded + ')'
          : '') +
        ' ORDER BY type, name',
      type ? [type] : hidden,
      Infinity,
    );
  }
  return { currentSchema, schemas, objects };
}
