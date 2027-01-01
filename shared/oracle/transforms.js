// Oracle's DDL transform uses metadata object paths, not display names.
export function metadataType(type) {
  return type === 'DATABASE LINK' ? 'DB_LINK' : type.replaceAll(' ', '_');
}

const common = {
  EMIT_SCHEMA: true,
  PRETTY: true,
  SQLTERMINATOR: false,
  INHERIT: false,
};
const physical = {
  SEGMENT_ATTRIBUTES: true,
  STORAGE: true,
  TABLESPACE: true,
};
const collation = { COLLATION_CLAUSE: null };
const specification = { SPECIFICATION: true, BODY: true };
const constraintOptions = {
  DWCS_CVT_CONSTRAINTS: false,
  CONSTRAINT_USE_DEFAULT_INDEX: false,
  CONSTRAINT_NAME_FROM_INDEX: false,
};
const byType = {
  TABLE: {
    ...physical,
    CONSTRAINTS: true,
    REF_CONSTRAINTS: true,
    CONSTRAINTS_AS_ALTER: false,
    PARTITIONING: true,
    SIZE_BYTE_KEYWORD: false,
    OID: false,
    ...collation,
    OMIT_ENCRYPTION_CLAUSE: false,
    DWCS_CVT_IOTS: false,
    ...constraintOptions,
    INCLUDE_SHARDING_CLAUSES: false,
    PCTSPACE: null,
    LOB_STORAGE: 'NO_CHANGE',
    TABLE_COMPRESSION_CLAUSE: null,
  },
  INDEX: { ...physical, PARTITIONING: true, PCTSPACE: null },
  CLUSTER: { ...physical, ...collation, PCTSPACE: null },
  CONSTRAINT: { ...physical, ...constraintOptions },
  TABLESPACE: { SEGMENT_ATTRIBUTES: true, REUSE: false, PCTSPACE: null },
  ROLLBACK_SEGMENT: { ...physical, PCTSPACE: null },
  USER: collation,
  ROLE: { REVOKE_FROM: null },
  MATERIALIZED_VIEW: { ...physical, ...collation },
  VIEW: { FORCE: true, ...collation },
  PACKAGE: { ...specification, ...collation },
  TYPE: { ...specification, ...collation, OID: false },
  PROCEDURE: collation,
  FUNCTION: collation,
  TRIGGER: collation,
  OUTLINE: { INSERT: false },
};
export const choices = {
  COLLATION_CLAUSE: ['NEVER', 'ALWAYS', 'NON_DEFAULT'],
  LOB_STORAGE: ['SECUREFILE', 'BASICFILE', 'DEFAULT', 'NO_CHANGE'],
};

function defaultKind(name, value) {
  if (name === 'PCTSPACE') return 'NUMBER';
  return typeof value === 'boolean' ? 'BOOLEAN' : 'TEXT';
}

export function legacyTransforms(type, options) {
  const flags = {
    EMIT_SCHEMA: options.includeSchema,
    SQLTERMINATOR: true,
  };
  if (type === 'TABLE') {
    flags.CONSTRAINTS = options.includeConstraints;
    flags.REF_CONSTRAINTS = options.includeConstraints;
  }
  if (['TABLE', 'INDEX', 'MATERIALIZED VIEW'].includes(type))
    flags.SEGMENT_ATTRIBUTES = options.includeStorage;
  return flags;
}

function parseDefault(value, kind) {
  if (value == null || value === '') return null;
  if (kind === 'BOOLEAN') {
    if (/^(true|yes|y|1)$/i.test(value)) return true;
    if (/^(false|no|n|0)$/i.test(value)) return false;
    return null;
  }
  if (kind === 'NUMBER') return Number.isFinite(+value) ? +value : null;
  return String(value);
}

export function oracleCatalog(type, rows = []) {
  const known = { ...common, ...byType[metadataType(type)] };
  const supported = new Map();
  for (const row of rows) {
    const name = row.param?.trim().toUpperCase();
    // DEFAULT resets a handle. It is an action, not an output property.
    if (!name || name === 'DEFAULT' || !/^[A-Z][A-Z0-9_]*$/.test(name))
      continue;
    const knownDefault = known[name];
    const datatype = row.datatype?.trim().toUpperCase();
    const kind = ['TEXT', 'BOOLEAN', 'NUMBER'].includes(datatype)
      ? datatype
      : defaultKind(name, knownDefault);
    const raw = String(row.default_val ?? '').trim();
    const value = parseDefault(raw, kind);
    supported.set(name, {
      name,
      kind,
      description: row.description,
      value:
        choices[name] && !choices[name].includes(value)
          ? (knownDefault ?? null)
          : (value ?? knownDefault ?? null),
    });
  }
  const fallback = !supported.size;
  const defaults = fallback ? known : common;
  for (const [name, value] of Object.entries(defaults)) {
    if (!supported.has(name))
      supported.set(name, {
        name,
        value,
        kind: defaultKind(name, value),
      });
  }
  const names = new Set([...Object.keys(known), ...supported.keys()]);
  return {
    fallback,
    fields: [...names].map((name) => supported.get(name)).filter(Boolean),
  };
}

export function disabledTransform(name, values) {
  if (['STORAGE', 'TABLESPACE'].includes(name))
    return values.SEGMENT_ATTRIBUTES === false;
  if (name === 'CONSTRAINTS_AS_ALTER') return values.CONSTRAINTS === false;
  if (name === 'PRESERVE_LOCAL') return values.PARTITIONING === true;
  return false;
}

export function validateTransforms(fields, overrides) {
  const allowed = new Map(fields.map((field) => [field.name, field]));
  const values = Object.fromEntries(fields.map((f) => [f.name, f.value]));
  for (const [name, value] of Object.entries(overrides)) {
    const field = allowed.get(name);
    if (
      !field ||
      (field.kind === 'BOOLEAN' && typeof value !== 'boolean') ||
      (field.kind === 'NUMBER' && !Number.isFinite(value)) ||
      (field.kind === 'TEXT' &&
        (typeof value !== 'string' || !value.trim() || value.length > 2000)) ||
      (choices[name] && !choices[name].includes(value))
    )
      return false;
    values[name] = value;
  }
  if (values.SPECIFICATION === false && values.BODY === false) return false;
  return !Object.keys(overrides).some((key) => disabledTransform(key, values));
}
