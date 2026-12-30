import { quoteIdentifier as quote } from './utils.js';
import { sequencePreview } from './sequence-comparison.js';
import { comparisonKey } from './comparison.js';
import { readDdl, createObject, commentChanges } from './migration-ddl.js';
import { alterTable } from './table-migration.js';

function postgresSequence(plan) {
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

function statements(plan) {
  const { type, name, from, to, engine, config } = plan;
  const drop = 'DROP ' + type + ' ' + name + ';';
  if (!from.metadata) return [drop];
  if (type === 'SEQUENCE') {
    if (engine === 'postgres') return postgresSequence(plan);
    if (to.metadata) {
      const row = {
        status: 'different',
        type,
        source: { sequenceDdl: from.metadata.definition },
        target: { name: to.name, sequenceDdl: to.metadata.definition },
      };
      const sql = sequencePreview(row, { ...config, target: to });
      return sql ? [sql] : [];
    }
  }

  const desired = readDdl(from, plan);
  if (!desired) return [];
  if (!to.metadata) {
    if (!desired.sql) return [];
    const create = createObject(plan, desired.sql);
    if (!create) return [];
    return [create, ...commentChanges(plan, desired.comments)];
  }
  const current = readDdl(to, plan);
  if (!current) return [];
  if (type === 'TABLE') return alterTable(plan, desired, current);
  if (!desired.sql || !current.sql) return [];
  if (
    comparisonKey(desired.sql, from.schema, config, type) ===
    comparisonKey(current.sql, to.schema, config, type)
  )
    return commentChanges(plan, desired.comments, current.comments);
  const create = createObject(plan, desired.sql);
  if (!create) return [];
  return [drop, create, ...commentChanges(plan, desired.comments)];
}

export function supportsMigration(type, engine) {
  return (
    ['TABLE', 'INDEX', 'SEQUENCE', 'MATERIALIZED VIEW'].includes(type) ||
    (engine === 'sqlite' && ['VIEW', 'TRIGGER'].includes(type))
  );
}

// Each script transforms its own pane into the opposite pane. Derive both
// independently: a reverse DDL script cannot restore discarded column data.
export function migrationScripts(row, config) {
  const { engine } = config;
  if (
    !supportsMigration(row.type, engine) ||
    row.systemIndex ||
    row.source?.error ||
    row.target?.error ||
    !['different', 'missingSource', 'missingTarget'].includes(row.status)
  )
    return null;

  function side(key) {
    const item = row[key];
    return {
      schema: config[key].schema,
      name:
        item?.name ??
        ((config.single && config[key].name) ||
          (row.source ?? row.target).name),
      metadata: item?.metadata,
      text: item?.text,
    };
  }
  function script(key, other) {
    const from = side(other);
    const to = side(key);
    const name = quote(to.schema) + '.' + quote(to.name);
    const plan = {
      from,
      to,
      name,
      config,
      engine,
      type: row.type,
      partial: false,
    };
    let sql = '';
    try {
      if ((!row[key] || to.metadata) && (!row[other] || from.metadata))
        sql = statements(plan).join('\n');
    } catch {
      // Unrecognized metadata must never result in a standalone DROP.
      plan.partial = true;
    }
    return {
      key,
      other,
      name,
      sql,
      orderDiff: plan.orderDiff,
      partial: plan.partial || (!sql && !plan.orderDiff),
      destructive: /\bDROP\b|RESTART|pg_catalog\.setval/i.test(sql),
    };
  }
  return [script('target', 'source'), script('source', 'target')];
}
