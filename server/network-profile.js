import { translate } from '../shared/i18n.js';
export function configureNetwork(profile, input, text, port) {
  profile.host = text(input.host);
  profile.port = Number(input.port || port);
  profile.database = text(input.database);
  profile.username = text(input.username);
  profile.ssl = input.ssl === true;
}
export function validateNetwork(profile, alias = false) {
  if (!profile.username || (!alias && (!profile.host || !profile.database)))
    throw new Error(translate('cs', 'error.connectionFields'));
  if (
    !Number.isInteger(profile.port) ||
    profile.port < 1 ||
    profile.port > 65535
  )
    throw new Error(translate('cs', 'error.port'));
}
