import { adapterFor } from './adapters.js';
export async function generateDefinition(
  records,
  type,
  object,
  options,
  fetchDdl,
) {
  return adapterFor(type).generateDefinition(
    records,
    object,
    options,
    fetchDdl,
  );
}
