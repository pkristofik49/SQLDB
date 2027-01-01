export const extraQuotes = true;
export const strictEnd = true;
export const normalize = (name) => name;
export function createBlock(word, offset) {
  return word(offset) === 'TRIGGER' ? { kind: 'trigger' } : null;
}
