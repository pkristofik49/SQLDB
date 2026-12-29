import oracledb from 'oracledb';
import { translate } from '../shared/i18n.js';

// Request-local handles avoid leaking transforms into subsequent SQL calls.
export const oracleDefinitionSql = `DECLARE
  h NUMBER;
  tr NUMBER;
  object_kind VARCHAR2(128) := :object_type;
  constraints_enabled BOOLEAN := :constraints_flag = 1;
BEGIN
  h := DBMS_METADATA.OPEN(object_kind);
  DBMS_METADATA.SET_FILTER(h, 'NAME', :object_name);
  DBMS_METADATA.SET_FILTER(h, 'SCHEMA', :object_schema);
  tr := DBMS_METADATA.ADD_TRANSFORM(h, 'DDL');
  DBMS_METADATA.SET_TRANSFORM_PARAM(tr, 'EMIT_SCHEMA', :schema_flag = 1);
  DBMS_METADATA.SET_TRANSFORM_PARAM(tr, 'SQLTERMINATOR', TRUE);
  IF object_kind = 'TABLE' THEN
    DBMS_METADATA.SET_TRANSFORM_PARAM(tr, 'CONSTRAINTS', constraints_enabled);
    DBMS_METADATA.SET_TRANSFORM_PARAM(tr, 'REF_CONSTRAINTS',
      constraints_enabled);
  END IF;
  IF object_kind IN ('TABLE', 'INDEX', 'MATERIALIZED_VIEW') THEN
    DBMS_METADATA.SET_TRANSFORM_PARAM(tr, 'SEGMENT_ATTRIBUTES',
      :storage_flag = 1);
  END IF;
  :ddl := DBMS_METADATA.FETCH_CLOB(h);
  DBMS_METADATA.CLOSE(h);
  h := NULL;
EXCEPTION WHEN OTHERS THEN
  IF h IS NOT NULL THEN
    BEGIN
      DBMS_METADATA.CLOSE(h);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;
  RAISE;
END;`;

export async function oracleDefinition(db, activity, object, options) {
  const parameters = {
    object_type: object.type.replaceAll(' ', '_'),
    object_name: object.name,
    object_schema: object.schema,
    schema_flag: Number(options.includeSchema),
    constraints_flag: Number(options.includeConstraints),
    storage_flag: Number(options.includeStorage),
  };
  return activity.run(oracleDefinitionSql, parameters, async () => {
    const result = await db.execute(
      oracleDefinitionSql,
      {
        ...parameters,
        ddl: { dir: oracledb.BIND_OUT, type: oracledb.CLOB },
      },
      { autoCommit: false },
    );
    const lob = result.outBinds.ddl;
    let text;
    try {
      text = typeof lob === 'string' ? lob : await lob?.getData();
    } finally {
      if (typeof lob !== 'string') lob?.destroy();
    }
    if (!text)
      throw new Error(translate('cs', 'error.definitionMetadataUnavailable'));
    return text;
  });
}
