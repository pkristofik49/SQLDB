import { adapterFor } from './adapters.js';
export async function tableTriggers(records, type, object) {
  return adapterFor(type).tableTriggers(records, object);
}
export async function tableIndexes(records, type, object) {
  return adapterFor(type).tableIndexes(records, object);
}
