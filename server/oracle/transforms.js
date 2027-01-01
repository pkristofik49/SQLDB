import oracledb from 'oracledb';
import { translate } from '../../shared/i18n.js';
import {
  metadataType,
  legacyTransforms,
  oracleCatalog,
  validateTransforms,
} from '../../shared/oracle/transforms.js';

export function createOracleCatalog(records) {
  const cache = new Map();
  return async (type) => {
    if (!cache.has(type)) {
      let rows;
      try {
        rows = await records(
          [
            'SELECT param, datatype, default_val, description',
            'FROM dbms_metadata_transform_params',
            "WHERE transform='DDL' AND object_type=:1 ORDER BY param",
          ].join('\n'),
          [metadataType(type)],
        );
      } catch (error) {
        if (![904, 942, 1031].includes(error.errorNum)) throw error;
      }
      cache.set(type, oracleCatalog(type, rows));
    }
    return cache.get(type);
  };
}

export function checkedTransforms(catalog, values, dependent = false) {
  const transforms = dependent
    ? Object.fromEntries(
        catalog.fields
          .filter(({ name }) => Object.hasOwn(values, name))
          .map(({ name }) => [name, values[name]]),
      )
    : values;
  if (!validateTransforms(catalog.fields, transforms))
    throw new Error(translate('cs', 'error.invalidDefinitionOptions'));
  return transforms;
}

function transformCalls(values, parameters) {
  const keys = Object.keys(values).sort();
  if (keys.includes('INHERIT'))
    keys.unshift(...keys.splice(keys.indexOf('INHERIT'), 1));
  return keys
    .map((name, i) => {
      const value = values[name];
      const boolean = typeof value === 'boolean';
      parameters['param' + i] = name;
      parameters['val' + i] = boolean ? Number(value) : value;
      const bind = ':val' + i;
      const expression = boolean
        ? bind + ' = 1'
        : typeof value === 'number'
          ? 'CAST(' + bind + ' AS NUMBER)'
          : 'CAST(' + bind + ' AS VARCHAR2(2000 CHAR))';
      return (
        '  DBMS_METADATA.SET_TRANSFORM_PARAM(tr, :param' +
        i +
        ', ' +
        expression +
        ');'
      );
    })
    .join('\n');
}

// Request-local handles avoid leaking transforms into subsequent SQL calls.
const oracleDefinitionSql = (calls) => `DECLARE
  h NUMBER;
  tr NUMBER;
  object_kind VARCHAR2(128) := :object_type;
BEGIN
  h := DBMS_METADATA.OPEN(object_kind);
  DBMS_METADATA.SET_FILTER(h, 'NAME', :object_name);
  DBMS_METADATA.SET_FILTER(h, 'SCHEMA', :object_schema);
  tr := DBMS_METADATA.ADD_TRANSFORM(h, 'DDL');
${calls}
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
    object_type: metadataType(object.type),
    object_name: object.name,
    object_schema: object.schema,
  };
  const transforms =
    options.transforms ?? legacyTransforms(object.type, options);
  const sql = oracleDefinitionSql(transformCalls(transforms, parameters));
  return activity.run(sql, parameters, async () => {
    const result = await db.execute(
      sql,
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
    const ddl = text?.trimStart();
    if (!ddl)
      throw new Error(translate('cs', 'error.definitionMetadataUnavailable'));
    return ddl;
  });
}
