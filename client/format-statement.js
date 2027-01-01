import { formatDialect } from 'sql-formatter';
import { tokenize } from './sql-statements.js';
import { scanSql } from './sql-highlight.js';
import * as oracle from './oracle/formatter.js';
import * as postgres from './postgres/formatter.js';
import * as sqlite from './sqlite/formatter.js';
const formatters = Object.freeze({ oracle, postgres, sqlite });
export function formatStatement(sql, engine) {
  const formatter = formatters[engine];
  return (
    formatter?.formatSpecial?.(sql, tokenize) ??
    formatDialect(sql, {
      dialect: formatter?.dialect,
      linesBetweenQueries: formatter?.linesBetweenQueries ?? 1,
    })
  );
}
// Only accept layout changes. Formatting must never hide an actual edit to
// a literal, identifier, directive or comment in a comparison.
export function formatForComparison(text) {
  const tokens = (source) => {
    const parts = [];
    scanSql(source, 'oracle', (token) => {
      if (token.trim()) parts.push(token);
    });
    return parts;
  };
  try {
    const formatted = formatStatement(text, 'oracle');
    const before = tokens(text);
    const after = tokens(formatted);
    if (
      before.length === after.length &&
      before.every((token, i) => token === after[i])
    )
      return formatted;
  } catch {
    // Unknown PL/SQL extensions cannot be safely formatted.
  }
  return null;
}
