import { defaults } from '../../shared/oracle/index.js';
import { translate } from '../../shared/i18n.js';
import { validTnsAlias } from '../../shared/oracle/settings.js';
import { configureNetwork, validateNetwork } from '../network-profile.js';
export function configure(profile, input, text) {
  configureNetwork(profile, input, text, defaults.port);
  if (
    input.oracleMode !== undefined &&
    !['thin', 'thick'].includes(input.oracleMode)
  )
    throw new Error(translate('cs', 'error.oracleMode'));
  profile.oracleMode = input.oracleMode || 'thin';
  profile.oracleClientLibDir = text(input.oracleClientLibDir, 2000);
  if (
    input.oracleConnectionType !== undefined &&
    !['basic', 'tns'].includes(input.oracleConnectionType)
  )
    throw new Error(translate('cs', 'error.oracleConnectionType'));
  profile.oracleConnectionType = input.oracleConnectionType || 'basic';
  profile.oracleTnsAlias = '';
  profile.oracleConfigDir = '';
  if (profile.oracleConnectionType === 'tns') {
    const alias =
      typeof input.oracleTnsAlias === 'string'
        ? input.oracleTnsAlias.trim()
        : '';
    if (!validTnsAlias(alias))
      throw new Error(translate('cs', 'error.oracleTnsAlias'));
    if (
      input.oracleConfigDir !== undefined &&
      (typeof input.oracleConfigDir !== 'string' ||
        input.oracleConfigDir.length > 2000 ||
        input.oracleConfigDir.includes('\0'))
    )
      throw new Error(translate('cs', 'error.oracleConfigDir'));
    profile.oracleTnsAlias = alias;
    profile.oracleConfigDir = text(input.oracleConfigDir, 2000);
    profile.host = '';
    profile.database = '';
    profile.port = defaults.port;
    profile.ssl = false;
  }
  validateNetwork(profile, profile.oracleConnectionType === 'tns');
}
