import {
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { translate } from '../shared/i18n.js';
import { checkDirectory } from './project-directory.js';

const maxChars = 4_000_000;

function invalid(status = 400) {
  const key = status === 409 ? 'workspace.fileConflict' : 'workspace.fileError';
  throw Object.assign(new Error(translate('cs', key)), { status });
}

export function checkWorksheetDirectory(value) {
  const folder = resolve(checkDirectory(value));
  const probe = join(folder, '.sqldb-' + randomUUID() + '.tmp');
  try {
    if (!lstatSync(folder).isDirectory()) invalid();
    writeFileSync(probe, '', { flag: 'wx', mode: 0o600 });
    unlinkSync(probe);
  } catch {
    throw new Error(translate('cs', 'settings.worksheetDirectoryError'));
  }
  return folder;
}

export function worksheetFiles(db, defaultFolder, getSettings) {
  // Only custom locations need a mapping. Legacy files follow SQLDB_DATA_DIR.
  db.exec(`
    CREATE TABLE IF NOT EXISTS worksheet_locations (
      file TEXT PRIMARY KEY,
      folder TEXT NOT NULL
    )
  `);
  const location = db.prepare(
    'SELECT folder FROM worksheet_locations WHERE file = ?',
  );
  const remember = db.prepare(
    'INSERT INTO worksheet_locations (file, folder) VALUES (?, ?)',
  );
  function locate(file, create = false) {
    if (!/^query-\d{13}-[a-f0-9]{16}\.sql$/.test(file)) invalid();
    const mapped = location.get(file)?.folder;
    let folder = mapped || defaultFolder;
    if (!mapped && create) {
      const custom = getSettings().worksheetDirectory;
      if (
        custom &&
        !lstatSync(join(defaultFolder, file), { throwIfNoEntry: false })
      )
        folder = custom;
    }
    if (folder === defaultFolder)
      mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (!lstatSync(folder).isDirectory()) invalid();
    return {
      target: join(folder, file),
      newFolder: !mapped && folder !== defaultFolder ? folder : null,
    };
  }
  function read(file) {
    return readTarget(locate(file).target);
  }
  function readTarget(target) {
    const stat = lstatSync(target, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile() || stat.size > maxChars * 4) invalid();
    const sql = readFileSync(target, 'utf8');
    if (sql.length > maxChars) invalid();
    return { sql, revision: revision(sql), filePath: target };
  }
  function revision(sql) {
    return createHash('sha256').update(sql).digest('hex');
  }
  function save(file, body) {
    const sql = body?.sql;
    if (typeof sql !== 'string' || sql.length > maxChars) invalid();
    const { target, newFolder } = locate(file, body.revision === null);
    const options = { flag: 'wx', mode: 0o600, flush: true };
    if (newFolder) {
      // Exclusive creation never replaces an unrelated file in this folder.
      try {
        writeFileSync(target, sql, options);
      } catch (error) {
        if (error.code === 'EEXIST') invalid(409);
        throw error;
      }
      remember.run(file, newFolder);
      return { revision: revision(sql), filePath: target };
    }
    const previous = readTarget(target);
    if (previous?.sql === sql)
      return { revision: previous.revision, filePath: target };
    if ((previous?.revision ?? null) !== body.revision) invalid(409);
    const temp = target + '.' + randomUUID() + '.tmp';
    writeFileSync(temp, sql, options);
    try {
      renameSync(temp, target);
    } catch (error) {
      unlinkSync(temp);
      throw error;
    }
    return { revision: revision(sql), filePath: target };
  }
  return { read, save };
}
