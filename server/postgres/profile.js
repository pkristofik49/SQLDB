import { defaults } from '../../shared/postgres/index.js';
import { configureNetwork, validateNetwork } from '../network-profile.js';
export function configure(profile, input, text) {
  configureNetwork(profile, input, text, defaults.port);
  validateNetwork(profile);
}
