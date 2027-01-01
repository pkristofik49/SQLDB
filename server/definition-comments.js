import {
  quoteIdentifier as quote,
  quoteLiteral,
  qualifiedName,
} from './definition-sql.js';
export function formatComments(rows, object, options, oracle = false) {
  const name = qualifiedName(object, options.includeSchema);
  const end =
    oracle && options.transforms && !options.transforms.SQLTERMINATOR
      ? ''
      : ';';
  // Object first, then exact column names, independent of DB collation.
  return rows
    .filter((row) => row.comment != null)
    .sort((a, b) => {
      if (a.name === b.name) return 0;
      if (a.name == null) return -1;
      if (b.name == null) return 1;
      return a.name < b.name ? -1 : 1;
    })
    .map(
      (row) =>
        `COMMENT ON ${
          row.name == null
            ? `${oracle ? 'TABLE' : object.type} ${name}`
            : `COLUMN ${name}.${quote(row.name)}`
        } IS ${quoteLiteral(row.comment)}${end}`,
    );
}
