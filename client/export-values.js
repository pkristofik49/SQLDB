export function fail(key) {
  throw Object.assign(new Error(key), { translationKey: 'export.' + key });
}
export const string = (s) => "'" + s.replaceAll("'", "''") + "'";
