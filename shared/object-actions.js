const compile = [
  'FUNCTION',
  'PROCEDURE',
  'PACKAGE',
  'PACKAGE BODY',
  'TRIGGER',
  'TYPE',
  'TYPE BODY',
  'VIEW',
  'MATERIALIZED VIEW',
  'SYNONYM',
  'PUBLIC SYNONYM',
];
const drop = [...compile, 'TABLE', 'INDEX', 'SEQUENCE'];

export function supportsAction(action, type) {
  if (action === 'compile') return compile.includes(type);
  return action === 'drop' && drop.includes(type);
}

export function actionTargets(action, objects, separatePackages) {
  const unique = new Map();
  for (const { schema, name, type } of objects) {
    const key = JSON.stringify([schema, name, type]);
    unique.set(key, { schema, name, type });
  }
  for (const { schema, name, type } of unique.values()) {
    if (action === 'drop' && ['PACKAGE', 'TYPE'].includes(type))
      unique.delete(JSON.stringify([schema, name, type + ' BODY']));
    if (action === 'compile' && !separatePackages && type === 'PACKAGE')
      unique.delete(JSON.stringify([schema, name, 'PACKAGE BODY']));
  }
  return [...unique.values()];
}
