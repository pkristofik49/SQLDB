import { adapterFor } from './adapters.js';
export async function exportKey(records, type, object) {
  return adapterFor(type).exportKey(records, object);
}
