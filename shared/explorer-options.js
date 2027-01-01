import { capabilities } from './database-engines.js';
import { outputDefaults, outputRange } from './oracle/dbms-output.js';
export const objectKinds = {
  TABLE: { labelKey: 'objects.table', icon: 'Table2' },
  VIEW: { labelKey: 'objects.view', icon: 'Eye' },
  'MATERIALIZED VIEW': { labelKey: 'objects.materialized_view', icon: 'Eye' },
  TRIGGER: { labelKey: 'objects.trigger', icon: 'Zap' },
  INDEX: { labelKey: 'objects.index', icon: 'KeyRound' },
  SEQUENCE: { labelKey: 'objects.sequence', icon: 'ListTree' },
  SYNONYM: { labelKey: 'objects.synonym', icon: 'ArrowUpRight' },
  'PUBLIC SYNONYM': { labelKey: 'objects.publicSynonym', icon: 'Globe' },
  PACKAGE: { labelKey: 'objects.package', icon: 'Layers' },
  'PACKAGE BODY': { labelKey: 'objects.package_body', icon: 'Layers' },
  PROCEDURE: { labelKey: 'objects.procedure', icon: 'Code2' },
  FUNCTION: { labelKey: 'objects.function', icon: 'Braces' },
  TYPE: { labelKey: 'objects.type', icon: 'Braces' },
  'TYPE BODY': { labelKey: 'objects.type_body', icon: 'Braces' },
  'DATABASE LINK': { labelKey: 'objects.database_link', icon: 'Plug' },
  DIRECTORY: { labelKey: 'objects.directory', icon: 'FolderOpen' },
  'JAVA SOURCE': { labelKey: 'objects.java_source', icon: 'FileCode2' },
  'JAVA CLASS': { labelKey: 'objects.java_class', icon: 'FileCode2' },
  'JAVA RESOURCE': { labelKey: 'objects.java_resource', icon: 'FileCode2' },
  LIBRARY: { labelKey: 'objects.library', icon: 'BookOpen' },
  JOB: { labelKey: 'objects.job', icon: 'Clock3' },
  PROGRAM: { labelKey: 'objects.program', icon: 'Code2' },
  SCHEDULE: { labelKey: 'objects.schedule', icon: 'Clock3' },
  CHAIN: { labelKey: 'objects.chain', icon: 'ListTree' },
  'EVALUATION CONTEXT': {
    labelKey: 'objects.evaluationContext',
    icon: 'Braces',
  },
  LOB: { labelKey: 'objects.lob', icon: 'Database' },
  RULE: { labelKey: 'objects.rule', icon: 'Code2' },
  'RULE SET': { labelKey: 'objects.ruleSet', icon: 'Layers' },
  'RECYCLE BIN': { labelKey: 'objects.recycleBin', icon: 'Trash2' },
};

export const defaultTypes = { order: Object.keys(objectKinds), hidden: [] };
export const queryDefaults = {
  systemBatchSize: 2000,
  systemTimeout: 30,
  userTimeout: 30,
  ...outputDefaults,
};
export function queryRange(key) {
  if (Object.hasOwn(outputDefaults, key)) return outputRange(key);
  return key === 'systemBatchSize'
    ? { min: 1, max: 100000 }
    : { min: 0, max: 2147483 };
}
export function validQueryOption(key, value) {
  const { min, max } = queryRange(key);
  return Number.isInteger(value) && value >= min && value <= max;
}
export function validTypes(value) {
  const { order, hidden } = value ?? {};
  return (
    [order, hidden].every(
      (list) =>
        Array.isArray(list) &&
        new Set(list).size === list.length &&
        list.every(
          (key) => typeof key === 'string' && Object.hasOwn(objectKinds, key),
        ),
    ) && order.length === defaultTypes.order.length
  );
}
export function hiddenTypes(types = defaultTypes, separate = true) {
  const hidden = new Set(types.hidden);
  if (!separate) {
    if (hidden.has('PACKAGE')) hidden.add('PACKAGE BODY');
    else hidden.delete('PACKAGE BODY');
  }
  return hidden;
}
export function engines(type) {
  return Object.keys(capabilities).filter((key) => {
    const features = capabilities[key];
    if (type === 'DATABASE LINK') return features.databaseLinks;
    if (type === 'RECYCLE BIN') return features.recycleBin;
    if (type === 'PACKAGE' || type === 'PACKAGE BODY') return features.packages;
    return (
      features.objectTypes === 'all' || features.objectTypes.includes(type)
    );
  });
}
