import { validateProfile } from './store.js';
import { adapterFor } from './adapters.js';
export async function probeDatabase(input, execute) {
  const profile = validateProfile({ ...input, username: 'probe' });
  return adapterFor(profile.type).testConnection(profile, execute);
}
