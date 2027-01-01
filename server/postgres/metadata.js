export async function postgresStructure(
  records,
  object,
  { includeComments = true } = {},
) {
  const binds = [object.schema, object.name];
  const rows = await records(
    [
      'SELECT a.attnum AS position, a.attname AS name, ' +
        'format_type(a.atttypid,a.atttypmod) ' +
        'AS type, NOT a.attnotnull AS nullable,',
      '    EXISTS(SELECT 1 FROM pg_index i WHERE i.indrelid=c.oid ' +
        'AND i.indisprimary AND a.attnum=ANY(i.indkey)) AS ' +
        '"primaryKey",',
      '    pg_get_expr(d.adbin,d.adrelid) AS "defaultValue", ',
    ].join('\n') +
      (includeComments ? 'col_description(c.oid,a.attnum)' : 'NULL') +
      ' AS "comment"\n    FROM pg_attribute a JOIN ' +
      'pg_class c ON c.oid=a.attrelid JOIN ' +
      'pg_namespace n ON n.oid=c.relnamespace\n    LEFT ' +
      'JOIN pg_attrdef d ON d.adrelid=c.oid AND ' +
      'd.adnum=a.attnum\n    WHERE n.nspname=$1 AND ' +
      'c.relname=$2 AND a.attnum>0 AND NOT ' +
      'a.attisdropped ORDER BY ' +
      'a.attnum',
    binds,
  );
  const comments = includeComments
    ? await records(
        [
          'SELECT obj_description(c.oid,\'pg_class\') AS "comment" FROM ' +
            'pg_class c',
          '    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ' +
            'n.nspname=$1 AND c.relname=$2',
        ].join('\n'),
        binds,
      )
    : [];
  return {
    columns: rows.map((c) => ({
      position: c.position,
      name: c.name,
      type: c.type,
      nullable: c.nullable,
      primaryKey: !!c.primarykey,
      defaultValue: c.defaultvalue,
      comment: c.comment ?? null,
    })),
    comment: comments[0]?.comment ?? null,
  };
}
