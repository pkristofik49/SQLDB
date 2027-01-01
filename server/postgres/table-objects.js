export async function tableTriggers(records, object) {
  const binds = [object.schema, object.name];
  const rows = await records(
    [
      'SELECT n.nspname AS schema, t.tgname AS name, t.tgenabled AS ' +
        'enabled, t.tgtype AS flags',
      '      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid ' +
        'JOIN pg_namespace n ON n.oid=c.relnamespace',
      '      WHERE n.nspname=$1 AND c.relname=$2 AND NOT ' +
        't.tgisinternal ORDER BY t.tgname',
    ].join('\n'),
    binds,
  );
  return rows.map((row) => ({
    ...row,
    objectName: `${row.name} ON ${object.name}`,
    status:
      { O: 'ENABLED', D: 'DISABLED', R: 'REPLICA', A: 'ALWAYS' }[row.enabled] ??
      row.enabled,
    timing:
      '' +
      (row.flags & 2 ? 'BEFORE' : row.flags & 64 ? 'INSTEAD OF' : 'AFTER') +
      ' ' +
      (row.flags & 1 ? 'EACH ROW' : 'STATEMENT'),
    event: [
      [4, 'INSERT'],
      [8, 'DELETE'],
      [16, 'UPDATE'],
      [32, 'TRUNCATE'],
    ]
      .filter(([flag]) => row.flags & flag)
      .map(([, name]) => name)
      .join(' OR '),
  }));
}
export async function tableIndexes(records, object) {
  const binds = [object.schema, object.name];
  return (
    await records(
      [
        'SELECT ni.nspname AS schema, ci.relname AS name, am.amname AS ' +
          'kind,',
        '    i.indisunique AS "unique", i.indisprimary AS ' +
          '"primaryKey", CASE WHEN i.indisvalid THEN \'VALID\' ELSE ' +
          "'INVALID' END AS status,",
        '    ARRAY(SELECT pg_get_indexdef(i.indexrelid,k,true) FROM ' +
          'generate_series(1,i.indnatts) AS k ORDER BY k) AS columns',
        '    FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN ' +
          'pg_namespace n ON n.oid=c.relnamespace',
        '    JOIN pg_class ci ON ci.oid=i.indexrelid JOIN pg_namespace ' +
          'ni ON ni.oid=ci.relnamespace JOIN pg_am am ON am.oid=ci.relam',
        '    WHERE n.nspname=$1 AND c.relname=$2 ORDER BY ' +
          'ni.nspname,ci.relname',
      ].join('\n'),
      binds,
    )
  ).map((row) => ({ ...row, primaryKey: !!row.primarykey }));
}
