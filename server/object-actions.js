import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { actionTargets, supportsAction } from '../shared/object-actions.js';
import { translate } from '../shared/i18n.js';
import { qualifiedName, quoteIdentifier } from './definition-sql.js';
import { oracleExplorerDetail } from './oracle-catalog.js';

const fail = (key) => {
  throw new Error(translate('cs', key));
};
const paired = (type) => type === 'PACKAGE' || type === 'TYPE';

function statement(action, object, separate) {
  const { type, name } = object;
  const target =
    type === 'PUBLIC SYNONYM'
      ? quoteIdentifier(name)
      : qualifiedName(object, true);
  if (action === 'drop') return `DROP ${type} ${target}`;
  const kind = type.replace(/ BODY$/, '');
  let part = '';
  if (kind !== type) part = ' BODY';
  else if (type === 'PACKAGE' && separate) part = ' SPECIFICATION';
  else if (type === 'TYPE') part = ' SPECIFICATION';
  return `ALTER ${kind} ${target} COMPILE${part}`;
}

async function inspect(records, object, both) {
  const { type, schema, name } = object;
  const pub = type === 'PUBLIC SYNONYM';
  const rows = await records(
    `SELECT object_type, object_id, status,
      TO_CHAR(last_ddl_time,'YYYYMMDDHH24MISS') AS changed
    FROM all_objects WHERE owner=:1 AND object_name=:2
      AND subobject_name IS NULL
      AND object_type IN (:3${both ? ',:4' : ''})
    ORDER BY object_type`,
    [
      pub ? 'PUBLIC' : schema,
      name,
      pub ? 'SYNONYM' : type,
      ...(both ? [type + ' BODY'] : []),
    ],
  );
  if (!rows.length || rows[0].object_type !== (pub ? 'SYNONYM' : type))
    fail('error.objectGone');
  if (pub) await oracleExplorerDetail(records, object);
  return rows;
}

export async function saveBackup(definitions, folder = 'backup') {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const date = new Date().toISOString().replaceAll(':', '-');
  const path = join(folder, `drop-${date}-${randomUUID()}.sql`);
  const text = definitions.join('\n\n') + '\n';
  await writeFile(path, text, { flag: 'wx', mode: 0o600, flush: true });
  if ((await readFile(path, 'utf8')) !== text) fail('explorer.backupFailed');
  return path;
}

export async function runObjectAction(
  { profile, records, execute, definition, inTransaction, save = saveBackup },
  request,
) {
  if (profile.readOnly) fail('error.readOnly');
  if (profile.type !== 'oracle' || inTransaction()) fail('explorer.blocked');
  const { action, objects, separatePackages = true, confirmed } = request ?? {};
  if (
    !Array.isArray(objects) ||
    !objects.length ||
    (action === 'drop' && confirmed !== true) ||
    objects.some(
      (o) =>
        !supportsAction(action, o?.type) ||
        [o.name, o.schema].some(
          (s) =>
            typeof s !== 'string' || !s || s.length > 128 || s.includes('\0'),
        ),
    )
  )
    fail('error.invalidObject');
  const targets = actionTargets(action, objects, separatePackages);
  const results = [];
  let backup;
  const snapshots = new Map();
  if (action === 'drop') {
    const definitions = [];
    for (const object of targets) {
      const both = paired(object.type);
      const rows = await inspect(records, object, both);
      snapshots.set(object, JSON.stringify(rows));
      for (const row of rows) {
        const type = paired(row.object_type)
          ? row.object_type + '_SPEC'
          : row.object_type;
        const ddl =
          object.type === 'PUBLIC SYNONYM'
            ? (await oracleExplorerDetail(records, object)).definition
            : await definition({ ...object, type });
        if (!/^\s*CREATE\s/i.test(ddl)) fail('explorer.backupFailed');
        definitions.push(ddl);
      }
    }
    backup = await save(definitions);
    if (!backup) fail('explorer.backupFailed');
  }
  for (const object of targets) {
    const both =
      paired(object.type) &&
      (action === 'drop' || (object.type === 'PACKAGE' && !separatePackages));
    try {
      const rows = await inspect(records, object, both);
      if (backup && snapshots.get(object) !== JSON.stringify(rows))
        fail('explorer.changed');
      await execute(statement(action, object, separatePackages));
      if (!backup) {
        const after = await inspect(records, object, both);
        if (after.some((row) => row.status === 'INVALID'))
          fail('explorer.invalid');
      }
      results.push({ object });
    } catch (error) {
      results.push({ object, error: error.message });
      if (backup) break;
    }
  }
  return { backup, results };
}
