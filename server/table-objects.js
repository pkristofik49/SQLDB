const quote = (name) => `"${name.replaceAll('"', '""')}"`;

export async function tableTriggers(records, dialect, object) {
  const binds = [object.schema, object.name];
  if (dialect === 'oracle')
    return records(
      [
        'SELECT owner AS "schema", trigger_name AS "name", status, ' +
          'trigger_type AS timing, triggering_event AS "event"',
        '    FROM all_triggers WHERE table_owner=:1 AND table_name=:2 ' +
          "AND base_object_type='TABLE' ORDER BY owner,trigger_name",
      ].join('\n'),
      binds,
    );
  if (dialect === 'postgres') {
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
        { O: 'ENABLED', D: 'DISABLED', R: 'REPLICA', A: 'ALWAYS' }[
          row.enabled
        ] ?? row.enabled,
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
  return (
    await records(
      'SELECT name FROM sqlite_schema WHERE ' +
        "type='trigger' AND tbl_name=? ORDER BY " +
        'name',
      [object.name],
    )
  ).map((row) => ({ ...row, schema: object.schema, status: 'ENABLED' }));
}

export async function tableIndexes(records, dialect, object) {
  const binds = [object.schema, object.name];
  if (dialect === 'oracle') {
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
  if (dialect === 'postgres')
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
