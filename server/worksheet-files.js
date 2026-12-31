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
import { validWorksheetName } from '../shared/worksheet-name.js';
import { checkDirectory } from './project-directory.js';

const maxChars = 4_000_000;
const legacy = /^query-\d{13}-[a-f0-9]{16}\.sql$/;
const writeOptions = { flag: 'wx', mode: 0o600, flush: true };

// Older clients require their exact name. New clients accept the next
// free number if multiple windows are created in the same second.
function* candidates(file) {
  if (legacy.test(file)) {
    yield file;
    return;
  }
  const prefix = file.slice(0, file.lastIndexOf('_') + 1);
  const first = Number(file.slice(prefix.length, -4));
  for (let n = first; n < first + 1000 && n < 1e10; n++)
    yield prefix + n + '.sql';
}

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
  function prepare(folder) {
    if (folder === defaultFolder)
      mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (!lstatSync(folder).isDirectory()) invalid();
  }
  function locate(file) {
    if (!legacy.test(file) && !validWorksheetName(file)) invalid();
    const folder = location.get(file)?.folder || defaultFolder;
    prepare(folder);
    return join(folder, file);
  }
  function read(file) {
    return readTarget(locate(file));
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
  function create(file, sql) {
    const folder = getSettings().worksheetDirectory || defaultFolder;
    prepare(folder);
    for (const name of candidates(file)) {
      if (location.get(name)) continue;
      if (
        folder !== defaultFolder &&
        lstatSync(join(defaultFolder, name), { throwIfNoEntry: false })
      )
        continue;
      const target = join(folder, name);
      try {
        writeFileSync(target, sql, writeOptions);
      } catch (error) {
        if (error.code === 'EEXIST') continue;
        throw error;
      }
      if (folder !== defaultFolder) remember.run(name, folder);
      return { file: name, revision: revision(sql), filePath: target };
    }
    invalid(legacy.test(file) ? 409 : 400);
  }
  function save(file, body) {
    const sql = body?.sql;
    if (typeof sql !== 'string' || sql.length > maxChars) invalid();
    if (body.revision === null && validWorksheetName(file))
      return create(file, sql);
    const target = locate(file);
    const previous = readTarget(target);
    if (previous?.sql === sql)
      return { revision: previous.revision, filePath: target };
    if ((previous?.revision ?? null) !== body.revision) invalid(409);
    if (!previous && !location.get(file)) return create(file, sql);
    const temp = target + '.' + randomUUID() + '.tmp';
    writeFileSync(temp, sql, writeOptions);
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
