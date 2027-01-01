export const nestedComments = true;
export const dollarQuotes = true;
export const escapeStrings = true;
export const normalize = (name) => name.toLowerCase();
export function literalEnd(source, i) {
  if (source[i] !== '$') return;
  const tag = source.slice(i).match(/^\$(?:[A-Za-z_]\w*)?\$/)?.[0];
  if (tag) {
    const end = source.indexOf(tag, i + tag.length);
    return end < 0 ? source.length : end + tag.length;
  }
}
export function createBlock(word, offset, index, tokens) {
  if (['FUNCTION', 'PROCEDURE'].includes(word(offset))) {
    for (
      let i = index + offset + 1;
      i < tokens.length && tokens[i].word !== ';';
      i++
    ) {
      if (tokens[i].word === 'BEGIN' && tokens[i + 1]?.word === 'ATOMIC')
        return { kind: 'routine', header: index + offset };
    }
  }
  return null;
}
