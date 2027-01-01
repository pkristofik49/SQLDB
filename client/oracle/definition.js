import { tokenize } from '../sql-statements.js';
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
export function display(sql, options, object) {
  if (options?.omitEditionClause) sql = omitOracleEditionClause(sql);
  if (options?.omitTriggerEnable && object?.type === 'TRIGGER')
    sql = omitOracleTriggerEnable(sql);
  return sql;
}
