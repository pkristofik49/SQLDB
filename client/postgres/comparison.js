export const types = [
  'TABLE',
  'VIEW',
  'MATERIALIZED VIEW',
  'INDEX',
  'TRIGGER',
  'SEQUENCE',
  'FUNCTION',
  'PROCEDURE',
];
export function schema(profile, objects) {
  return objects[0]?.schema || 'public';
}
export const lowerCaseIdentifiers = true;
