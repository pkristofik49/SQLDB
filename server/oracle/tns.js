import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import oracledb from 'oracledb';
import { translate } from '../../shared/i18n.js';

export function oracleConfigDir(profile, environment = process.env) {
  const explicit =
    profile.oracleConfigDir?.trim() || environment.TNS_ADMIN?.trim();
  if (explicit)
    return basename(explicit).toLowerCase() === 'tnsnames.ora'
      ? dirname(resolve(explicit))
      : resolve(explicit);
  const candidates = [];
  const client = profile.oracleClientLibDir?.trim();
  if (client) {
    if (['bin', 'lib', 'lib64'].includes(basename(client).toLowerCase()))
      candidates.push(join(client, '..', 'network', 'admin'));
    candidates.push(join(client, 'network', 'admin'));
  } else if (environment.ORACLE_HOME) {
    candidates.push(join(environment.ORACLE_HOME, 'network', 'admin'));
  }
  return candidates
    .map((path) => resolve(path))
    .find((path) => existsSync(join(path, 'tnsnames.ora')));
}

export async function listOracleTnsAliases(
  input,
  driver = oracledb,
  environment = process.env,
) {
  for (const key of ['oracleClientLibDir', 'oracleConfigDir']) {
    if (
      input[key] !== undefined &&
      (typeof input[key] !== 'string' ||
        input[key].length > 2000 ||
        input[key].includes('\0'))
    )
      throw new Error(translate('cs', 'error.oracleConfigDir'));
  }
  const configDir = oracleConfigDir(input, environment);
  if (!configDir) throw new Error(translate('cs', 'error.oracleTnsDirectory'));
  try {
    const aliases = await driver.getNetworkServiceNames(configDir);
    return { configDir, aliases: [...new Set(aliases)].sort() };
  } catch {
    throw new Error(translate('cs', 'error.oracleTnsRead'));
  }
}
