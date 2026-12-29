// Preserve the Oracle type name and reconstruct modifiers from its catalog.
export function formatOracleType(column) {
  const type = column.type || '',
    upper = type.toUpperCase();
  if (upper === 'VARCHAR2' || upper === 'VARCHAR' || upper === 'CHAR') {
    const unit =
      column.char_used === 'C'
        ? 'CHAR'
        : column.char_used === 'B'
          ? 'BYTE'
          : '';
    const length =
      column.char_used === 'C'
        ? column.char_length
        : (column.data_length ?? column.char_length);
    return length != null
      ? `${type}(${length}${unit ? ` ${unit}` : ''})`
      : type;
  }
  if (upper === 'NVARCHAR2' || upper === 'NCHAR')
    return column.char_length != null ? `${type}(${column.char_length})` : type;
  if (upper === 'NUMBER') {
    if (column.data_precision != null)
      return (
        '' +
        type +
        '(' +
        column.data_precision +
        (column.data_scale != null ? `,${column.data_scale}` : '') +
        ')'
      );
    if (column.data_scale != null) return `${type}(*,${column.data_scale})`;
  }
  if (upper === 'FLOAT' && column.data_precision != null)
    return `${type}(${column.data_precision})`;
  if ((upper === 'RAW' || upper === 'UROWID') && column.data_length != null)
    return `${type}(${column.data_length})`;
  return type;
}

export async function oracleStructure(records, object) {
  const binds = [object.schema, object.name];
  const rows = await records(
    [
      'SELECT c.column_id AS "position",',
      '    c.column_name AS "name", c.data_type AS "type", ' +
        'c.data_length, c.char_length, c.char_used,',
      '    c.data_precision, c.data_scale, c.nullable, ' +
        'c.data_default AS "defaultValue", cm.comments AS ' +
        '"comment",',
      '    (SELECT COUNT(*) FROM all_cons_columns cc JOIN ' +
        'all_constraints ac ON ac.owner=cc.owner AND ' +
        'ac.constraint_name=cc.constraint_name',
      "      WHERE ac.constraint_type='P' AND cc.owner=c.owner AND " +
        'cc.table_name=c.table_name AND cc.column_name=c.column_name) ' +
        'AS "primaryKey"',
      '    FROM all_tab_columns c LEFT JOIN all_col_comments cm ON ' +
        'cm.owner=c.owner AND cm.table_name=c.table_name AND ' +
        'cm.column_name=c.column_name',
      '    WHERE c.owner=:1 AND c.table_name=:2 ORDER BY c.column_id',
    ].join('\n'),
    binds,
  );
  const comments = await records(
    'SELECT comments AS "comment" FROM all_tab_comments WHERE ' +
      'owner=:1 AND table_name=:2',
    binds,
  );
  return {
    columns: rows.map((c) => ({
      position: c.position,
      name: c.name,
      type: formatOracleType(c),
      nullable: c.nullable === 'Y',
      primaryKey: !!c.primarykey,
      defaultValue: c.defaultvalue,
      comment: c.comment ?? null,
    })),
    comment: comments[0]?.comment ?? null,
  };
}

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
