import { plsql } from 'sql-formatter';
export const dialect = {
  ...plsql,
  tokenizerOptions: {
    ...plsql.tokenizerOptions,
    variableTypes: [
      ...plsql.tokenizerOptions.variableTypes,
      { regex: '\\$\\$[A-Za-z_][A-Za-z0-9_$#]*' },
    ],
    reservedDataTypePhrases: [
      ...plsql.tokenizerOptions.reservedDataTypePhrases,
      'WITH TIME ZONE',
      'WITH LOCAL TIME ZONE',
    ],
  },
};
export const linesBetweenQueries = 0;
export function formatSpecial(sql, tokenize) {
  const tokens = tokenize(sql, 'oracle');
  if (['BEGIN', 'DECLARE'].includes(tokens[0]?.word))
    return formatBlock(sql, tokens);
}
// Anonymous blocks contain procedural statements, not independent queries.
// Change whitespace between tokens only. Comments and literals stay intact.
function formatBlock(source, tokens) {
  const stack = [];
  const indent = () => '  '.repeat(Math.min(stack.length, 64));
  let output = '';
  let offset = 0;
  let newline = true;
  let condition = false;
  let previous = '';
  let cases = 0;
  for (const token of tokens) {
    const gap = source.slice(offset, token.start);
    const word = token.kind === 'word' ? token.word : '';
    const top = stack.at(-1);
    let open = '';
    if (word === 'CASE' && previous !== 'END') cases++;
    else if (word === 'END' && cases) cases--;
    else if (!cases && previous !== 'END') {
      if (word === 'DECLARE' || word === 'BEGIN') {
        if (word === 'BEGIN' && top === 'DECLARE') stack.pop();
        newline = true;
        open = word;
      } else if (word === 'END') {
        if (top === 'HANDLER') stack.pop();
        stack.pop();
        newline = true;
      } else if (word === 'EXCEPTION' && newline) {
        open = 'EXCEPTION';
        stack.pop();
      } else if (word === 'IF' || word === 'ELSIF' || word === 'ELSE') {
        if (word !== 'IF') stack.pop();
        if (word === 'ELSE') open = 'IF';
        else condition = true;
        newline = true;
      } else if (word === 'LOOP') open = 'LOOP';
      else if (word === 'WHEN' && top === 'HANDLER' && newline) stack.pop();
      else if (word === 'THEN') {
        if (condition) open = 'IF';
        else if (top === 'EXCEPTION') open = 'HANDLER';
        condition = false;
      }
    }

    if (gap.trim()) {
      output += gap.trimEnd() + '\n' + indent();
    } else if (newline) {
      output += (output ? '\n' : '') + indent();
    } else if (gap.includes('\n') && top !== 'DECLARE') {
      output += '\n' + indent() + '  ';
    } else if (gap) output += ' ';
    output += source.slice(token.start, token.end);
    offset = token.end;
    if (open) stack.push(open);
    newline = !!open || token.word === ';';
    previous = word;
  }
  return output + source.slice(offset).trimEnd();
}
