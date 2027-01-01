import { validateProfile } from './store.js';
import { adapterFor } from './adapters.js';
import { hierarchyError } from './connection-hierarchy.js';
import {
  sameCredentialTarget,
  validateCredentialOptions,
} from './credentials.js';

export async function testConnection(input, store, sessions) {
  const profile = validateProfile({
    ...input,
    name: 'SQLDB',
    createFile: false,
    readOnly: true,
    autoCommit: false,
  });
  let { password } = validateCredentialOptions(input);
  if (input.savedUserId !== undefined) {
    const user = store.get(input.savedUserId);
    if (
      !user?.hasSavedPassword ||
      user.parentUserId ||
      !sameCredentialTarget(user, profile) ||
      (profile.type === 'oracle' &&
        (user.oracleMode !== profile.oracleMode ||
          user.oracleClientLibDir !== profile.oracleClientLibDir))
    )
      throw hierarchyError('error.savedPasswordUnavailable');
    password = store.getPassword(user.id);
  }
  const id = await sessions.open(profile, password ?? '');
  try {
    await adapterFor(profile.type).verifySession?.(sessions, id);
    return { ok: true };
  } finally {
    await sessions.close(id);
  }
}
