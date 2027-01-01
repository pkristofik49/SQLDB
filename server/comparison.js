import { adapterFor } from './adapters.js';
import { compareObjects } from './compare-objects.js';

export async function comparisonBatch(engine, ...args) {
  return compareObjects(adapterFor(engine).comparison, ...args);
}
