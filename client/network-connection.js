export function ready(p) {
  return (
    !!p.host.trim() &&
    !!p.database.trim() &&
    Number.isInteger(p.port) &&
    p.port > 0 &&
    p.port < 65536
  );
}
export function address(profile) {
  return `${profile.host}:${profile.port}/${profile.database}`;
}
export function initialSchema(profile) {
  return (profile.proxySchema || profile.username)?.toUpperCase();
}
