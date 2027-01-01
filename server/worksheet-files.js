import { limits } from '../shared/runtime-limits.js';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { translate } from '../shared/i18n.js';
import { validWorksheetName } from '../shared/worksheet-name.js';
import { checkDirectory } from './project-directory.js';

const maxChars = limits.worksheetLength;
const legacy = /^query-\d{13}-[a-f0-9]{16}\.sql$/;
const writeOptions = { flag: 'wx', mode: 0o600, flush: true };

// A project name is a single directory component, never a path.
function projectFolderName(name) {
  const clean = name.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  let folder = '';
  let bytes = 0;
  for (const char of clean) {
    bytes += Buffer.byteLength(char);
    if (bytes > 250) break;
    folder += char;
  }
  folder = folder.replace(/[. ]+$/, '_');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(folder))
    folder = '_' + folder;
  return folder;
}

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
  // Keep the original file binding even after a project is renamed or deleted.
  db.exec(`
    CREATE TABLE IF NOT EXISTS worksheet_locations (
      file TEXT PRIMARY KEY,
      folder TEXT NOT NULL,
      project_id INTEGER
    )
  `);
  const columns = db.prepare('PRAGMA table_info(worksheet_locations)').all();
  if (!columns.some((column) => column.name === 'project_id'))
    db.exec('ALTER TABLE worksheet_locations ADD COLUMN project_id INTEGER');
  const projectById = db.prepare(
    'SELECT id, name, directory FROM projects WHERE id = ?',
  );
  const location = db.prepare(
    'SELECT folder, project_id FROM worksheet_locations WHERE file = ?',
  );
  const remember = db.prepare(`
    INSERT INTO worksheet_locations (file, folder, project_id) VALUES (?, ?, ?)
    ON CONFLICT(file) DO UPDATE SET
      folder=excluded.folder, project_id=excluded.project_id
  `);
  function getProject(id) {
    // A project may have been deleted while a draft was offline.
    if (!id) return null;
    if (typeof id !== 'string') invalid();
    return projectById.get(id);
  }
  function prepare(folder) {
    if (folder === defaultFolder)
      mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (!lstatSync(folder).isDirectory()) invalid();
  }
  function destination(project) {
    if (project?.directory) {
      const folder = resolve(checkDirectory(project.directory));
      prepare(folder);
      return folder;
    }
    const root = getSettings().worksheetDirectory || defaultFolder;
    prepare(root);
    if (!project) return root;
    const folder = join(root, projectFolderName(project.name));
    if (dirname(folder) !== root) invalid();
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    prepare(folder);
    return folder;
  }
  function locate(file, binding) {
    if (!legacy.test(file) && !validWorksheetName(file)) invalid();
    const folder = binding?.folder || defaultFolder;
    prepare(folder);
    return join(folder, file);
  }
  function read(file) {
    return readTarget(locate(file, location.get(file)));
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
  function writeNew(file, sql, folder, project) {
    const target = join(folder, file);
    try {
      writeFileSync(target, sql, writeOptions);
    } catch (error) {
      if (error.code === 'EEXIST') return null;
      throw error;
    }
    if (project || folder !== defaultFolder)
      remember.run(file, folder, project?.id ?? null);
    return { file, revision: revision(sql), filePath: target };
  }
  function create(file, sql, project) {
    const folder = destination(project);
    for (const name of candidates(file)) {
      if (location.get(name)) continue;
      if (
        folder !== defaultFolder &&
        lstatSync(join(defaultFolder, name), { throwIfNoEntry: false })
      )
        continue;
      const saved = writeNew(name, sql, folder, project);
      if (saved) return saved;
    }
    invalid(legacy.test(file) ? 409 : 400);
  }
  function save(file, body) {
    const sql = body?.sql;
    if (typeof sql !== 'string' || sql.length > maxChars) invalid();
    if (body.revision === null && validWorksheetName(file))
      return create(file, sql, getProject(body.projectId));
    const binding = location.get(file);
    const target = locate(file, binding);
    const previous = readTarget(target);
    if (previous?.sql === sql)
      return { revision: previous.revision, filePath: target };
    if ((previous?.revision ?? null) !== body.revision) invalid(409);
    const project = binding?.project_id ? null : getProject(body.projectId);
    if (!previous && !binding) return create(file, sql, project);
    if (project) {
      // Adopt pre-existing project drafts on their next real edit.
      const folder = destination(project);
      if (target !== join(folder, file))
        return writeNew(file, sql, folder, project) ?? invalid(409);
      remember.run(file, folder, project.id);
    }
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
  return { read, save, defaultDirectory: () => destination(null) };
}
