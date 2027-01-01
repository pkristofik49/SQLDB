import { dialects } from './dialects.js';
const keywords = new Set(
  (
    'SELECT FROM WHERE JOIN LEFT RIGHT INNER OUTER FULL CROSS ON ' +
    'AS AND OR NOT NULL IS IN LIKE BETWEEN ORDER BY GROUP HAVING ' +
    'LIMIT OFFSET INSERT INTO VALUES UPDATE SET DELETE MERGE USING ' +
    'MATCHED CREATE ALTER DROP TABLE VIEW INDEX TRIGGER BEGIN END ' +
    'DECLARE REPLACE PROCEDURE FUNCTION PACKAGE BODY TYPE WITH ' +
    'DISTINCT ASC DESC UNION INTERSECT MINUS ALL CASE WHEN THEN ' +
    'ELSE ELSIF EXISTS TRUE FALSE RETURN RETURNING FETCH FIRST ' +
    'NEXT ROW ROWS ONLY COMMIT ROLLBACK SAVEPOINT TRANSACTION READ ' +
    'IF LOOP WHILE FOR FORALL REVERSE EXIT CONTINUE GOTO EXCEPTION ' +
    'RAISE OTHERS NO_DATA_FOUND TOO_MANY_ROWS DUP_VAL_ON_INDEX ' +
    'CURSOR OPEN CLOSE BULK COLLECT EXECUTE IMMEDIATE IN OUT INOUT ' +
    'NOCOPY CONSTANT DEFAULT PRAGMA AUTHID DEFINER CURRENT_USER ' +
    'DETERMINISTIC PIPELINED PIPE RESULT_CACHE PARALLEL_ENABLE ' +
    'EDITIONABLE NONEDITIONABLE BEFORE AFTER EACH OF REFERENCING ' +
    'NEW OLD INSTEAD COMPOUND FOLLOWS ENABLE DISABLE ' +
    'RESTRICT_REFERENCES AUTONOMOUS_TRANSACTION RECORD VARRAY ' +
    'ARRAY SUBTYPE OBJECT UNDER MEMBER STATIC MAP CONSTRUCTOR ' +
    'OVERRIDING FINAL INSTANTIABLE NOTFOUND FOUND ISOPEN ROWCOUNT ' +
    'ROWTYPE'
  ).split(/\s+/),
);
const types = new Set(
  (
    'NUMBER NUMERIC DECIMAL INTEGER INT PLS_INTEGER ' +
    'BINARY_INTEGER SIMPLE_INTEGER FLOAT BINARY_FLOAT ' +
    'BINARY_DOUBLE VARCHAR VARCHAR2 NVARCHAR2 CHAR NCHAR BOOLEAN ' +
    'DATE TIMESTAMP INTERVAL CLOB NCLOB BLOB RAW LONG NATURAL ' +
    'POSITIVE SMALLINT BIGINT REAL TEXT BYTEA BOOL TIMESTAMPTZ UUID'
  ).split(/\s+/),
);
const functions = new Set(
  (
    'COUNT SUM AVG MIN MAX COALESCE ROUND UPPER ' +
    'LOWER NOW CAST CONCAT LENGTH CURRENT_TIMESTAMP ' +
    'NVL NVL2 DECODE TO_CHAR TO_DATE TO_NUMBER ' +
    'TO_TIMESTAMP TRUNC SUBSTR INSTR REPLACE ' +
    'REGEXP_LIKE REGEXP_REPLACE REGEXP_SUBSTR LTRIM ' +
    'RTRIM TRIM ABS MOD POWER CEIL FLOOR SYSDATE ' +
    'SYSTIMESTAMP SQLERRM SQLCODE ' +
    'RAISE_APPLICATION_ERROR DBMS_OUTPUT PUT_LINE ' +
    'DBMS_METADATA ' +
    'GET_DDL'
  ).split(/\s+/),
);
const escapeHtml = (text) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

// Render text only: all source tokens are escaped before adding fixed markup.
// This lexer also accepts incomplete tokens while the user is typing.
export function highlightSql(
  source = '',
  dialect = '',
  splitLines = false,
  marks = [],
) {
  const parts = [];
  let mark = 0;
  scanSql(source ?? '', dialect, (token, style, end) => {
    let start = end - token.length;
    let safe = '';
    while (mark < marks.length && marks[mark][0] < end) {
      const [from, to] = marks[mark];
      if (from > start) safe += escapeHtml(source.slice(start, from));
      const part = source.slice(Math.max(from, start), Math.min(to, end));
      safe += '<mark>' + escapeHtml(part) + '</mark>';
      start = Math.min(end, to);
      if (to > end) break;
      mark++;
    }
    safe += escapeHtml(source.slice(start, end));
    if (splitLines && style && safe.includes('\n'))
      safe = safe.replaceAll('\n', `</span>\n<span class="syntax-${style}">`);
    parts.push(style ? `<span class="syntax-${style}">${safe}</span>` : safe);
  });
  return parts.join('');
}

export function scanSql(text, dialect, visit) {
  const rules = dialects[dialect];
  const word = /[\p{L}_][\p{L}\p{N}_$#]*/uy,
    number = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fFdD]?/y;
  const alternative = /(?:nq|q)'/iy,
    space = /\s+/y,
    qualifier = /\s*\./y,
    dollar = /\$(?:[A-Za-z_]\w*)?\$/y;
  function match(expression, index) {
    expression.lastIndex = index;
    return expression.exec(text)?.[0];
  }
  // Keep the declaration context across whitespace, comments and schema dots.
  let routineName = false;
  function identifierStyle(upper, end) {
    if (routineName) {
      if (match(qualifier, end)) return '';
      routineName = false;
      return 'function';
    }
    if (upper === 'PROCEDURE' || upper === 'FUNCTION') routineName = true;
    if (keywords.has(upper)) return 'keyword';
    if (types.has(upper)) return 'type';
    if (functions.has(upper)) return 'function';
    return '';
  }
  for (let i = 0; i < text.length;) {
    const start = i,
      char = text[i];
    let style = '';
    if (text.startsWith('--', i)) {
      const end = text.indexOf('\n', i + 2);
      i = end < 0 ? text.length : end;
      style = 'comment';
    } else if (text.startsWith('/*', i)) {
      let depth = 1;
      i += 2;
      while (i < text.length && depth) {
        // Only PostgreSQL nests block comments. In PL/SQL the first
        // closing delimiter ends the comment even on a line like /**/.
        if (rules?.nestedComments && text.startsWith('/*', i)) {
          depth++;
          i += 2;
        } else if (text.startsWith('*/', i)) {
          depth--;
          i += 2;
        } else i++;
      }
      style = 'comment';
    } else {
      const prefix =
        (char === 'q' || char === 'Q' || char === 'n' || char === 'N') &&
        match(alternative, i);
      // Oracle inquiry directives and PostgreSQL strings both start with $$.
      // For unbound SQL, prefer a complete dollar-quoted literal.
      const tag =
        char === '$' && (!dialect || rules?.dollarQuotes) && match(dollar, i);
      const inquiry =
        char === '$' &&
        text[i + 1] === '$' &&
        (rules?.inquiryDirectives ||
          (!dialect && text.indexOf('$$', i + 2) < 0)) &&
        match(word, i + 2);
      if (prefix) {
        const open = text[i + prefix.length],
          close = { '[': ']', '{': '}', '(': ')', '<': '>' }[open] || open;
        const end = text.indexOf(`${close}'`, i + prefix.length + 1);
        i = end < 0 ? text.length : end + 2;
        style = 'string';
      } else if (inquiry) {
        i += 2 + inquiry.length;
        style = 'keyword';
        routineName = false;
      } else if (tag) {
        const end = text.indexOf(tag, i + tag.length);
        i = end < 0 ? text.length : end + tag.length;
        style = 'string';
      } else if (rules?.extraQuotes && (char === '[' || char === '`')) {
        const end = text.indexOf(char === '[' ? ']' : char, i + 1);
        i = end < 0 ? text.length : end + 1;
        style = 'string';
      } else if (char === "'" || char === '"') {
        const escapes =
          char === "'" &&
          /[eE]/.test(text[i - 1] ?? '') &&
          !/[\w$]/.test(text[i - 2] ?? '');
        i++;
        while (i < text.length) {
          if (escapes && text[i] === '\\') {
            i = Math.min(i + 2, text.length);
            continue;
          }
          if (text[i] === char) {
            if (text[i + 1] === char) {
              i += 2;
              continue;
            }
            i++;
            break;
          }
          i++;
        }
        style =
          char === '"' && routineName ? identifierStyle(null, i) : 'string';
      } else {
        const identifier = match(word, i),
          numeric = !identifier && match(number, i),
          whitespace = !identifier && !numeric && match(space, i);
        if (identifier) {
          i += identifier.length;
          style = identifierStyle(identifier.toUpperCase(), i);
        } else if (numeric) {
          i += numeric.length;
          style = 'number';
        } else {
          if (!whitespace && char !== '.') routineName = false;
          if (!whitespace && '(),;.:=<>!+-*/|%&^~'.includes(char)) {
            style = 'operator';
          }
          i += whitespace?.length || 1;
        }
      }
    }
    if (style === 'number' || style === 'string') routineName = false;
    visit(text.slice(start, i), style, i);
  }
}
