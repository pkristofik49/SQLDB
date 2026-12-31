// Split only at SQL boundaries, never inside comments or literals.
export function tokenize(source, dialect) {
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
    const alternative =
      dialect === 'oracle' &&
      !/[\w$#]/.test(source[i - 1] || '') &&
      source.slice(i).match(/^(?:nq|q)'/i);
    if (alternative) {
      const open = source[i + alternative[0].length],
        close = { '[': ']', '{': '}', '(': ')', '<': '>' }[open] || open;
      const end = source.indexOf(`${close}'`, i + alternative[0].length + 1);
      i = end < 0 ? source.length : end + 2;
      tokens.push({ start, end: i, kind: 'literal' });
      continue;
    }
    if (dialect === 'postgres' && char === '$') {
      const tag = source.slice(i).match(/^\$(?:[A-Za-z_]\w*)?\$/)?.[0];
      if (tag) {
        const end = source.indexOf(tag, i + tag.length);
        i = end < 0 ? source.length : end + tag.length;
        tokens.push({ start, end: i, kind: 'literal' });
        continue;
      }
    }
    if (
      char === "'" ||
      char === '"' ||
      (dialect === 'sqlite' && (char === '`' || char === '['))
    ) {
      const close = char === '[' ? ']' : char;
      const escapes =
        dialect === 'postgres' &&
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
    if (dialect === 'oracle' && char === '/') {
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

// DBMS_METADATA can return several CREATE headers (specification and body).
// Use token positions so quoted SQL, comments and identifiers stay intact.
export function omitOracleEditionClause(sql) {
  const tokens = tokenize(sql, 'oracle');
  let result = '',
    offset = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].word !== 'CREATE') continue;
    let j = i + 1;
    if (tokens[j]?.word === 'OR' && tokens[j + 1]?.word === 'REPLACE') j += 2;
    if (tokens[j]?.word === 'NO' && tokens[j + 1]?.word === 'FORCE') j += 2;
    else if (['FORCE', 'NOFORCE', 'PUBLIC'].includes(tokens[j]?.word)) j++;
    const clause = tokens[j];
    if (!['EDITIONABLE', 'NONEDITIONABLE'].includes(clause?.word)) continue;
    result += sql.slice(offset, clause.start);
    offset = clause.end;
    while (sql[offset] === ' ' || sql[offset] === '\t') offset++;
  }
  return result + sql.slice(offset);
}

// DBMS_METADATA appends ENABLE with or without SQL*Plus terminators.
export function omitOracleTriggerEnable(sql) {
  const tokens = tokenize(sql, 'oracle');
  if (tokens.at(-1)?.word === ';') tokens.pop();
  if (tokens.at(-1)?.word !== 'ENABLE') return sql;
  const qualified = tokens.at(-3)?.word === '.';
  const alter = tokens.at(qualified ? -6 : -4);
  if (
    alter?.word !== 'ALTER' ||
    tokens.at(qualified ? -5 : -3)?.word !== 'TRIGGER'
  )
    return sql;
  return sql.slice(0, alter.start).trimEnd();
}

function blockKind(tokens, index, dialect) {
  const word = (offset) => tokens[index + offset]?.word;
  if (dialect === 'oracle' && ['BEGIN', 'DECLARE'].includes(word(0)))
    return { kind: 'anonymous' };
  if (
    dialect === 'oracle' &&
    word(0) === 'WITH' &&
    ['FUNCTION', 'PROCEDURE'].includes(word(1))
  )
    return { kind: 'with' };
  if (word(0) !== 'CREATE') return null;
  let offset = 1;
  if (word(offset) === 'OR' && word(offset + 1) === 'REPLACE') offset += 2;
  if (
    ['EDITIONABLE', 'NONEDITIONABLE', 'TEMP', 'TEMPORARY'].includes(
      word(offset),
    )
  )
    offset++;
  if (dialect === 'sqlite')
    return word(offset) === 'TRIGGER' ? { kind: 'trigger' } : null;
  if (
    dialect === 'postgres' &&
    ['FUNCTION', 'PROCEDURE'].includes(word(offset))
  ) {
    for (
      let i = index + offset + 1;
      i < tokens.length && tokens[i].word !== ';';
      i++
    ) {
      if (tokens[i].word === 'BEGIN' && tokens[i + 1]?.word === 'ATOMIC')
        return { kind: 'routine', header: index + offset };
    }
  }
  if (dialect !== 'oracle') return null;
  const type = word(offset);
  if (['FUNCTION', 'PROCEDURE'].includes(type))
    return { kind: 'routine', header: index + offset };
  if (type === 'PACKAGE' || (type === 'TYPE' && word(offset + 1) === 'BODY'))
    return { kind: 'package' };
  if (type === 'TRIGGER') return { kind: 'trigger' };
  return null;
}

export function splitSqlStatements(source, dialect = 'sqlite') {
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
    if (dialect === 'oracle' && token.slash) {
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
      dialect === 'oracle' &&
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
        (dialect === 'oracle' && ['IF', 'LOOP'].includes(word))) &&
      (root.started || stack.length || word === 'CASE')
    )
      stack.push({ kind: word.toLowerCase() });
    else if (word === 'END') {
      if (
        dialect === 'sqlite' &&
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
