import { probe } from '../network-probe.js';
import { hierarchyError } from '../connection-hierarchy.js';
import { oracleConfigDir } from './tns.js';
import { isOracleTns } from '../../shared/oracle/settings.js';
async function addresses(profile, configDir) {
  if (!isOracleTns(profile)) return [profile];
  if (!configDir) throw hierarchyError('error.oracleTnsDirectory');
  try {
    // Reuse the installed Thin driver's TNS parser, including ADDRESS_LIST.
    const driver = await import('oracledb/lib/thin/sqlnet/networkSession.js');
    const plan = await driver.default.resolveAddress(profile.oracleTnsAlias, {
      configDir,
    });
    return plan.descriptionList.flatMap((d) => d.cOpts);
  } catch {
    throw hierarchyError('error.oracleTnsRead');
  }
}
export function testConnection(profile, execute) {
  const configDir = isOracleTns(profile) ? oracleConfigDir(profile) : undefined;
  const { host, port } = profile;
  const env = { ...process.env };
  if (configDir) env.TNS_ADMIN = configDir;
  const address = host.includes(':') ? '[' + host + ']' : host;
  const protocol = profile.ssl ? 'tcps' : 'tcp';
  const args = [
    profile.oracleTnsAlias ||
      `${protocol}://${address}:${port}/${profile.database}`,
    '1',
  ];
  return probe(
    'tnsping',
    args,
    env,
    () => addresses(profile, configDir),
    execute,
  );
}
