import { sequencePreview } from './sequence-comparison.js';
export function sequence({ type, from, to, config }) {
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
export const types = ['TABLE', 'INDEX', 'SEQUENCE', 'MATERIALIZED VIEW'];
export const dropPrimaryKey = true;
export function modify({ a, b, differs, sql, column, plan, remapSchema }) {
  const changes = [];
  if (differs('type')) changes.push(remapSchema(a.type, plan));
  if (differs('value'))
    changes.push('DEFAULT ' + remapSchema(a.value ?? 'NULL', plan));
  if (a.nullable !== b.nullable) changes.push(a.nullable ? 'NULL' : 'NOT NULL');
  return changes.length
    ? [sql + ' MODIFY (' + column + ' ' + changes.join(' ') + ');']
    : [];
}
export const commentType = 'TABLE';
export const emptyComment = "''";
export const addColumn = (def) => 'ADD (' + def + ')';
