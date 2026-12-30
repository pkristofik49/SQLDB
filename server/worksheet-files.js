import {
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { translate } from '../shared/i18n.js';

const maxChars = 4_000_000;

function invalid(status = 400) {
  const key = status === 409 ? 'workspace.fileConflict' : 'workspace.fileError';
  throw Object.assign(new Error(translate('cs', key)), { status });
}

export function worksheetFiles(directory) {
  const folder = join(directory, 'worksheets');
  function path(file) {
    if (!/^query-\d{13}-[a-f0-9]{16}\.sql$/.test(file)) invalid();
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (lstatSync(folder).isSymbolicLink()) invalid();
    return join(folder, file);
  }
  function read(file) {
    const target = path(file);
    const stat = lstatSync(target, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile() || stat.size > maxChars * 4) invalid();
    const sql = readFileSync(target, 'utf8');
    if (sql.length > maxChars) invalid();
    return { sql, revision: revision(sql) };
  }
  function revision(sql) {
    return createHash('sha256').update(sql).digest('hex');
  }
  function save(file, body) {
    const sql = body?.sql;
    if (typeof sql !== 'string' || sql.length > maxChars) invalid();
    const previous = read(file);
    if (previous?.sql === sql) return { revision: previous.revision };
    if ((previous?.revision ?? null) !== body.revision) invalid(409);
    const target = path(file);
    const temp = target + '.' + randomUUID() + '.tmp';
    writeFileSync(temp, sql, { flag: 'wx', mode: 0o600, flush: true });
    try {
      renameSync(temp, target);
    } catch (error) {
      unlinkSync(temp);
      throw error;
    }
    return { revision: revision(sql) };
  }
  return { read, save };
}
