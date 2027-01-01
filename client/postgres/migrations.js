import { quoteIdentifier as quote } from '../utils.js';
export function sequence(plan) {
  const { from, to, name, config } = plan;
  const source = JSON.parse(from.metadata.definition);
  const target = to.metadata ? JSON.parse(to.metadata.definition) : null;
  const clauses = [];
  if (!['smallint', 'integer', 'bigint'].includes(source.data_type)) return [];
  if (source.data_type !== target?.data_type)
    clauses.push('AS ' + source.data_type);
  const fields = {
    increment_by: 'INCREMENT BY',
    min_value: 'MINVALUE',
    max_value: 'MAXVALUE',
    start_value: 'START WITH',
    cache_size: 'CACHE',
  };
  for (const [key, clause] of Object.entries(fields)) {
    if (source[key] == null || source[key] === target?.[key]) continue;
    if (!/^-?\d+$/.test(source[key])) return [];
    clauses.push(clause + ' ' + source[key]);
  }
  if (source.cycle !== target?.cycle)
    clauses.push(source.cycle ? 'CYCLE' : 'NO CYCLE');
  const sql = [];
  if (clauses.length)
    sql.push(
      (target ? 'ALTER' : 'CREATE') +
        ' SEQUENCE ' +
        name +
        '\n  ' +
        clauses.join('\n  ') +
        ';',
    );
  if (
    config.sequence.compareCurrent &&
    source.last_value !== target?.last_value
  ) {
    if (/^-?\d+$/.test(source.last_value))
      sql.push(
        "SELECT pg_catalog.setval('" +
          name.replaceAll("'", "''") +
          "'::regclass, " +
          source.last_value +
          ', true);',
      );
    else plan.partial = true;
  }
  if (source.sequenceowner && source.sequenceowner !== target?.sequenceowner)
    sql.push(
      'ALTER SEQUENCE ' +
        name +
        ' OWNER TO ' +
        quote(source.sequenceowner) +
        ';',
    );
  return sql;
}
export const types = ['TABLE', 'INDEX', 'SEQUENCE', 'MATERIALIZED VIEW'];
export const unqualifiedIndex = true;
export function modify({ a, b, differs, sql, column, plan, remapSchema }) {
  const changes = [];
  if (differs('type')) changes.push('TYPE ' + remapSchema(a.type, plan));
  if (differs('value'))
    changes.push(
      a.value == null
        ? 'DROP DEFAULT'
        : 'SET DEFAULT ' + remapSchema(a.value, plan),
    );
  if (a.nullable !== b.nullable)
    changes.push(a.nullable ? 'DROP NOT NULL' : 'SET NOT NULL');
  return changes.map(
    (part) => sql + ' ALTER COLUMN ' + column + ' ' + part + ';',
  );
}
