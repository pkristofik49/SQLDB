// Resolve the PK in the original worksheet, including its current schema.
export async function exportKey(records, { name, schema }) {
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
