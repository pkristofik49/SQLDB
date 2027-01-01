export { systemIndexKeys } from './catalog.js';
export const directLookup = true;
export const ddlTypes = ['INDEX'];
export function normalize(type, definition) {
  if (type === 'SEQUENCE' && !/^\s*CREATE\s+SEQUENCE\b/i.test(definition))
    return null;
  return definition;
}

const sourceKinds = new Set([
  'PACKAGE',
  'PACKAGE BODY',
  'TYPE',
  'TYPE BODY',
  'PROCEDURE',
  'FUNCTION',
  'TRIGGER',
]);
// Fetch each specification independently of its body. ALL_SOURCE also works
// for accessible code where DBMS_METADATA.GET_DDL is restricted.
export async function compareSources(
  records,
  schema,
  type,
  names,
  unavailable,
) {
  if (!sourceKinds.has(type)) return null;
  const slots = names.map((_, i) => ':' + (i + 3)).join(',');
  const lines = await records(
    [
      'SELECT name, text FROM all_source WHERE owner=:1 AND type=:2',
      'AND name IN (' + slots + ') ORDER BY name, line',
    ].join('\n'),
    [schema, type, ...names],
    Infinity,
  );
  const code = new Map();
  for (const { name, text } of lines) {
    if (!code.has(name)) code.set(name, []);
    code.get(name).push(text ?? '');
  }
  return names.map((name) => {
    const definition = code.get(name)?.join('');
    return definition?.trim() ? { definition } : unavailable();
  });
}
