import { quoteIdentifier as quote } from './utils.js';
import { adapterFor, adapters } from './adapters.js';
import { comparisonKey } from './comparison.js';
import { readDdl, createObject, commentChanges } from './migration-ddl.js';
import { alterTable } from './table-migration.js';

function statements(plan) {
  const { type, name, from, to, engine, config } = plan;
  const drop = 'DROP ' + type + ' ' + name + ';';
  if (!from.metadata) return [drop];
  if (type === 'SEQUENCE') {
    const sql = adapterFor(engine).migrations.sequence?.(plan);
    if (sql) return sql;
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
  return adapters[engine]?.migrations.types.includes(type) ?? false;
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
