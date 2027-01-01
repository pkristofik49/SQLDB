export const slashTerminator = true;
export const nestedRoutines = true;
export const inquiryDirectives = true;
export const normalize = (name) => name.toUpperCase();
export function literalEnd(source, i) {
  const alternative =
    !/[\w$#]/.test(source[i - 1] || '') && source.slice(i).match(/^(?:nq|q)'/i);
  if (alternative) {
    const open = source[i + alternative[0].length],
      close = { '[': ']', '{': '}', '(': ')', '<': '>' }[open] || open;
    const end = source.indexOf(`${close}'`, i + alternative[0].length + 1);
    return end < 0 ? source.length : end + 2;
  }
}
export function blockStart(word) {
  if (['BEGIN', 'DECLARE'].includes(word(0))) return { kind: 'anonymous' };
  if (word(0) === 'WITH' && ['FUNCTION', 'PROCEDURE'].includes(word(1)))
    return { kind: 'with' };
}
export function createBlock(word, offset, index) {
  const type = word(offset);
  if (['FUNCTION', 'PROCEDURE'].includes(type))
    return { kind: 'routine', header: index + offset };
  if (type === 'PACKAGE' || (type === 'TYPE' && word(offset + 1) === 'BODY'))
    return { kind: 'package' };
  if (type === 'TRIGGER') return { kind: 'trigger' };
  return null;
}
