import * as oracle from './oracle/index.js';
import * as postgres from './postgres/index.js';
import * as sqlite from './sqlite/index.js';

// Preserve the order of the connection menu and the Explorer legend.
export const engines = Object.freeze({ postgres, oracle, sqlite });
export const databaseNames = Object.fromEntries(
  Object.entries(engines).map(([key, engine]) => [key, engine.name]),
);
export const capabilities = {
  oracle: oracle.capabilities,
  postgres: postgres.capabilities,
  sqlite: sqlite.capabilities,
};
export function endpointFields(profile) {
  const engine = engines[profile.type];
  return Object.fromEntries(
    engine.endpointKeys
      .map((key) => [key, profile[key] ?? engine.defaults[key]])
      .filter(([, v]) => v !== undefined),
  );
}
export function connectionIdentity(profile) {
  return engines[profile?.type]?.identity?.(profile) ?? [];
}
export function cloneScope(source, target, settings = {}) {
  if (source.type !== target.type) return 'definition';
  if (!source.type || !capabilities[source.type].credentials) return 'access';
  const before = endpointFields(source);
  const after = endpointFields(target);
  const same = engines[source.type].endpointKeys.every(
    (key) => before[key] === after[key],
  );
  if (same) return 'credentials';
  return settings.clonePasswordsOnTargetChange === true
    ? 'remoteCredentials'
    : 'accounts';
}
export function validDisabledEngines(value) {
  return (
    Array.isArray(value) &&
    new Set(value).size === value.length &&
    value.every(
      (key) => typeof key === 'string' && Object.hasOwn(databaseNames, key),
    )
  );
}
