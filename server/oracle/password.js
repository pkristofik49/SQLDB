import { sameCredentialTarget } from '../credentials.js';
import { hierarchyError } from '../connection-hierarchy.js';
import { translate } from '../../shared/i18n.js';

export async function changeOraclePassword(store, sessions, id, input) {
  const profile = store.get(id);
  if (
    profile?.type !== 'oracle' ||
    !sameCredentialTarget(profile, input?.target)
  )
    throw hierarchyError('error.connectionChanged', 409);
  const user = store.get(profile.credentialId);
  const { newPassword } = input;
  const saved = input.useSavedPassword === true;
  if (saved && (!user?.hasSavedPassword || input.password !== undefined))
    throw hierarchyError('error.savedPasswordUnavailable');
  const password = saved ? store.getPassword(user.id) : input.password;
  if (password && password === newPassword)
    throw hierarchyError('passwordChange.same');
  if (
    !user ||
    user.parentUserId ||
    user.type !== 'oracle' ||
    ![password, newPassword].every(
      (value) =>
        typeof value === 'string' && value.length && value.length <= 10000,
    )
  )
    throw hierarchyError('error.passwordOptions');
  // Always authenticate the owner of the credentials, even for proxy logins.
  let session;
  try {
    session = await sessions.open(user, password, newPassword);
  } catch (error) {
    const code = error.message?.match(/(?:ORA|NJS|DPI)-\d+/)?.[0];
    if (!code) throw hierarchyError('passwordChange.uncertain');
    throw new Error(code + ' · ' + translate('cs', 'passwordChange.failed'));
  }
  await sessions.close(session);
  sessions.updatePassword(user, newPassword);
  const current = store.get(user.id);
  if (!sameCredentialTarget(user, current))
    return { changed: true, storageFailed: true };
  if (current.hasSavedPassword) {
    try {
      store.saveCredentials(user.id, {
        savePassword: true,
        password: newPassword,
      });
    } catch {
      return { changed: true, storageFailed: true };
    }
  }
  return { changed: true };
}
