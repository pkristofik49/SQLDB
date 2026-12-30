import { formatDialect, plsql, postgresql, sqlite } from 'sql-formatter';

const dialects = { oracle: plsql, postgres: postgresql, sqlite };

export function formatStatement(sql, engine) {
  return formatDialect(sql, { dialect: dialects[engine] });
}
