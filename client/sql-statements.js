import { dialects } from './dialects.js';
// Split only at SQL boundaries, never inside comments or literals.
export function tokenize(source, dialect) {
  const rules = dialects[dialect];
  const tokens = [];
  for (let i = 0; i < source.length;) {
    const start = i,
      char = source[i];
    if (/\s/.test(char)) {
      i++;
      continue;
    }
    if (source.startsWith('--', i)) {
      const end = source.indexOf('\n', i + 2);
      i = end < 0 ? source.length : end + 1;
      continue;
    }
    if (source.startsWith('/*', i)) {
      let depth = 1;
      i += 2;
      while (i < source.length && depth) {
        if (source.startsWith('/*', i)) {
          depth++;
          i += 2;
        } else if (source.startsWith('*/', i)) {
          depth--;
          i += 2;
        } else i++;
      }
      continue;
    }
    const end = rules?.literalEnd?.(source, i);
    if (end !== undefined) {
      i = end;
      tokens.push({ start, end: i, kind: 'literal' });
      continue;
    }
    if (
      char === "'" ||
      char === '"' ||
      (rules?.extraQuotes && (char === '`' || char === '['))
    ) {
      const close = char === '[' ? ']' : char;
      const escapes =
        rules?.escapeStrings &&
        char === "'" &&
        /[eE]/.test(source[i - 1] || '') &&
        !/[\w$]/.test(source[i - 2] || '');
      i++;
      while (i < source.length) {
        if (escapes && source[i] === '\\') {
          i = Math.min(i + 2, source.length);
          continue;
        }
        if (source[i] === close) {
          if (source[i + 1] === close && char !== '[') {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      tokens.push({ start, end: i, kind: 'literal' });
      continue;
    }
    const word = source.slice(i).match(/^[\p{L}_][\p{L}\p{N}_$#]*/u)?.[0];
    if (word) {
      i += word.length;
      tokens.push({
        start,
        end: i,
        kind: [':', '$'].includes(source[i - word.length - 1])
          ? 'literal'
          : 'word',
        word: word.toUpperCase(),
      });
      continue;
    }
    i++;
    let slash = false;
    if (rules?.slashTerminator && char === '/') {
      const lineStart = source.lastIndexOf('\n', start - 1) + 1,
        nextNewline = source.indexOf('\n', i),
        lineEnd = nextNewline < 0 ? source.length : nextNewline;
      slash =
        !source.slice(lineStart, start).trim() &&
        /^\s*(?:--[^\r\n]*)?$/.test(source.slice(i, lineEnd));
    }
    tokens.push({ start, end: i, kind: 'symbol', word: char, slash });
  }
  return tokens;
}

function blockKind(tokens, index, dialect) {
  const word = (offset) => tokens[index + offset]?.word;
  const rules = dialects[dialect];
  const start = rules?.blockStart?.(word);
  if (start) return start;
  if (word(0) !== 'CREATE') return null;
  let offset = 1;
  if (word(offset) === 'OR' && word(offset + 1) === 'REPLACE') offset += 2;
  if (
    ['EDITIONABLE', 'NONEDITIONABLE', 'TEMP', 'TEMPORARY'].includes(
      word(offset),
    )
  )
    offset++;
  return rules?.createBlock?.(word, offset, index, tokens) ?? null;
}

export function splitSqlStatements(source, dialect = 'sqlite') {
  const rules = dialects[dialect];
  const tokens = tokenize(source, dialect),
    statements = [];
  let segmentStart = 0,
    first = null,
    root = null,
    stack = [],
    complete = false,
    skip = -1;
  let line = 1,
    scanned = 0;
  function finish(sqlEnd, lastToken, end = sqlEnd) {
    const raw = source.slice(segmentStart, sqlEnd);
    if (first !== null && raw.trim()) {
      // Mark the SQL itself, skipping any leading comments.
      while (scanned < tokens[first].start) {
        if (source[scanned++] === '\n') line++;
      }
      statements.push({
        sql: raw.trim(),
        start: segmentStart + raw.search(/\S/),
        end,
        line,
        caret: lastToken.end,
      });
    }
    segmentStart = end;
    first = null;
    root = null;
    stack = [];
    complete = false;
    skip = -1;
  }
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index],
      word = token.word;
    if (token.slash) {
      if (first === null && statements.length)
        statements.at(-1).end = token.end;
      finish(token.start, tokens[index - 1], token.end);
      continue;
    }
    if (first === null) {
      if (word === ';') {
        segmentStart = token.end;
        continue;
      }
      first = index;
      root = blockKind(tokens, index, dialect);
    }
    if (word === ';') {
      if (
        !root ||
        complete ||
        (root.external && !stack.length) ||
        (root.mainQuery && !stack.length) ||
        (root.call && !root.started)
      )
        finish(token.end, token);
      else if (
        stack.at(-1)?.kind === 'routine' &&
        !stack.at(-1).declared &&
        !stack.at(-1).started
      )
        stack.pop();
      continue;
    }
    if (!root || token.kind !== 'word' || index === skip) continue;
    if (word === 'COMPOUND' && root.kind === 'trigger') root.compound = true;
    if (word === 'LANGUAGE' && !stack.length) root.external = true;
    if (word === 'CALL' && root.kind === 'trigger' && !root.started)
      root.call = true;
    if (word === 'SELECT' && root.kind === 'with' && !stack.length)
      root.mainQuery = true;
    if (
      rules?.nestedRoutines &&
      ['FUNCTION', 'PROCEDURE'].includes(word) &&
      index !== root.header
    )
      stack.push({ kind: 'routine', started: false, declared: false });
    else if (['IS', 'AS'].includes(word) && stack.at(-1)?.kind === 'routine')
      stack.at(-1).declared = true;
    else if (word === 'BEGIN') {
      const routine =
        stack.at(-1)?.kind === 'routine' && !stack.at(-1).started
          ? stack.at(-1)
          : null;
      const owner = routine || (!stack.length && !root.started ? root : null);
      if (owner) owner.started = true;
      stack.push({ kind: 'begin', owner });
    } else if (
      (word === 'CASE' ||
        (rules?.nestedRoutines && ['IF', 'LOOP'].includes(word))) &&
      (root.started || stack.length || word === 'CASE')
    )
      stack.push({ kind: word.toLowerCase() });
    else if (word === 'END') {
      if (
        rules?.strictEnd &&
        stack.at(-1)?.kind === 'begin' &&
        ![';', 'BEGIN'].includes(tokens[index - 1]?.word)
      )
        continue;
      const qualifier = tokens[index + 1]?.word;
      if (['IF', 'LOOP', 'CASE'].includes(qualifier)) {
        stack.pop();
        skip = index + 1;
      } else {
        const frame = stack.pop();
        if (frame?.kind === 'begin' && frame.owner) {
          if (frame.owner === root) {
            if (!root.compound) complete = true;
          } else if (stack.at(-1) === frame.owner) stack.pop();
        } else if (!frame && ['package', 'trigger'].includes(root.kind))
          complete = true;
      }
    }
  }
  finish(source.length, tokens.at(-1));
  return statements;
}

export function statementAtCursor(source, cursor, dialect = 'sqlite') {
  const statements = splitSqlStatements(source, dialect);
  const position = Math.max(0, Math.min(cursor, source.length));
  return (
    statements.find(
      (statement) => position >= statement.start && position < statement.end,
    ) ||
    statements.find((statement) => statement.start >= position) ||
    statements.at(-1) ||
    null
  );
}

export function statementsFromCursorLine(source, cursor, dialect = 'sqlite') {
  const position = Math.max(0, Math.min(cursor, source.length));
  const start = position === 0 ? 0 : source.lastIndexOf('\n', position - 1) + 1;
  const skipped = source.slice(0, start).split('\n').length - 1;
  return splitSqlStatements(source.slice(start), dialect).map((statement) => ({
    ...statement,
    start: statement.start + start,
    end: statement.end + start,
    line: statement.line + skipped,
    caret: statement.caret + start,
  }));
}
