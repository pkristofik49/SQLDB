import { limits } from '../shared/runtime-limits.js';
import {
  lstatSync,
  linkSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { isUtf8 } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { translate } from '../shared/i18n.js';
import {
  isSqlFile,
  validWorksheetName,
  validTitle,
  worksheetFolders,
} from '../shared/worksheet-name.js';
import { checkDirectory } from './project-directory.js';

const documentKey = /^w-[a-f0-9]{32}$/;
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

// The tab ID is global, but every directory has its own sequence.
function* availableNames(folder, reserved = []) {
  const used = new Set(reserved.map((title) => title.toLowerCase() + '.sql'));
  if (lstatSync(folder, { throwIfNoEntry: false })) {
    for (const name of readdirSync(folder)) used.add(name.toLowerCase());
  }
  for (let number = 1; ; number++) {
    const name = 'sqleditor_' + number + '.sql';
    if (!used.has(name)) yield name;
  }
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

export function worksheetFiles(db, defaultFolder, getSettings, getProfile) {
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
  if (!columns.some((column) => column.name === 'filename'))
    db.exec('ALTER TABLE worksheet_locations ADD COLUMN filename TEXT');
  const projectById = db.prepare(
    'SELECT id, name, directory FROM projects WHERE id = ?',
  );
  const location = db.prepare(
    'SELECT folder, project_id, filename FROM worksheet_locations ' +
      'WHERE file = ?',
  );
  const byPath = db.prepare(`
    SELECT file FROM worksheet_locations
    WHERE folder = ? AND COALESCE(filename, file) = ?
  `);
  const forget = db.prepare('DELETE FROM worksheet_locations WHERE file = ?');
  const bind = db.prepare(`
    INSERT INTO worksheet_locations(file, folder, project_id, filename)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(file) DO UPDATE SET filename=excluded.filename
  `);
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
  function destination(project, profile = null, create = true) {
    const base = project?.directory
      ? resolve(checkDirectory(project.directory))
      : getSettings().worksheetDirectory || defaultFolder;
    if (create || lstatSync(base, { throwIfNoEntry: false })) prepare(base);
    const parts = worksheetFolders(profile);
    if (project && !project.directory)
      parts.unshift(projectFolderName(project.name));
    let folder = base;
    for (const part of parts) {
      const child = join(folder, part);
      if (dirname(child) !== folder) invalid();
      const stat = lstatSync(child, { throwIfNoEntry: false });
      if (stat && !stat.isDirectory()) invalid();
      if (!stat && create) mkdirSync(child, { mode: 0o700 });
      folder = child;
    }
    return folder;
  }
  function locate(file, binding) {
    if (!binding?.filename && !legacy.test(file) && !validWorksheetName(file))
      invalid();
    const folder = binding?.folder || defaultFolder;
    prepare(folder);
    if (binding?.filename && relative(folder, realpathSync(folder))) invalid();
    return join(folder, binding?.filename || file);
  }
  function openFile(target) {
    const folder = dirname(target);
    const fileName = basename(target);
    const data = readTarget(target);
    if (!data) invalid(404);
    let file = byPath.get(folder, fileName)?.file;
    if (!file) {
      file = 'w-' + randomUUID().replaceAll('-', '');
      bind.run(file, folder, null, fileName);
    }
    return { ...data, file, fileName, fileReadOnly: !isSqlFile(fileName) };
  }
  function read(file) {
    const binding = location.get(file);
    const data = readTarget(locate(file, binding));
    if (data && binding?.filename) data.fileName = binding.filename;
    return data;
  }
  function readTarget(target) {
    const stat = lstatSync(target, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile() || stat.size > maxChars * 4) invalid();
    const bytes = readFileSync(target);
    if (bytes.includes(0) || !isUtf8(bytes)) invalid();
    const sql = bytes.toString('utf8');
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
  function newFolder(body, create) {
    const profile = body.connectionId ? getProfile(body.connectionId) : null;
    if (body.connectionId && !profile) invalid();
    const project = profile ? getProject(body.projectId) : null;
    return destination(project, profile, create);
  }
  function suggest(body) {
    const folder = newFolder(body, false);
    const names = availableNames(folder);
    // Leave room for other open drafts without reserving files on disk.
    return {
      names: Array.from({ length: limits.windows }, () => names.next().value),
    };
  }
  function createDocument(file, body) {
    const { sql, title, custom } = body;
    if (!sql.trim() || !validTitle(title)) invalid();
    if (!custom && !/^sqleditor_[1-9]\d{0,9}$/.test(title)) invalid();
    const folder = newFolder(body, true);
    const names = custom
      ? [title + '.sql']
      : availableNames(folder, body.reserved);
    for (const name of names) {
      const target = join(folder, name);
      try {
        writeFileSync(target, sql, writeOptions);
      } catch (error) {
        if (error.code === 'EEXIST') continue;
        throw error;
      }
      try {
        bind.run(
          file,
          folder,
          (body.connectionId && body.projectId) || null,
          name,
        );
      } catch (error) {
        unlinkSync(target);
        throw error;
      }
      return { fileName: name, revision: revision(sql), filePath: target };
    }
    invalid(409);
  }
  function rename(file, body) {
    if (!validTitle(body?.title)) invalid();
    const binding = location.get(file);
    const pending = !binding && documentKey.test(file) && !body.revision;
    const source = pending ? null : locate(file, binding);
    const folder = source ? dirname(source) : newFolder(body, false);
    if (source && !isSqlFile(source)) invalid();
    const fileName = body.title + (source ? extname(source) : '.sql');
    const target = join(folder, fileName);
    if (source !== target && lstatSync(target, { throwIfNoEntry: false }))
      invalid(409);
    if (!source) return { fileName };
    const previous = readTarget(source);
    if (!previous || previous.revision !== body.revision) invalid(412);
    return moveFile(source, target, file, binding);
  }
  function fileAction(source, body) {
    const stat = lstatSync(source, { bigint: true });
    if (!stat.isFile()) invalid();
    const folder = dirname(source);
    const name = basename(source);
    const file = byPath.get(folder, name)?.file;
    const stamp = revision(
      [source, stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(
        '\0',
      ),
    );
    if (body.action === 'inspect') return { file, stamp, filePath: source };
    if (body.stamp !== stamp) invalid(412);
    if (body.revision && readTarget(source)?.revision !== body.revision)
      invalid(412);
    if (body.action === 'delete') {
      unlinkSync(source);
      if (file) forget.run(file);
      return { deleted: true };
    }
    if (body.action !== 'rename' || !validTitle(body.title)) invalid();
    const target = join(folder, body.title + extname(name));
    return moveFile(source, target, file, file && location.get(file));
  }
  function moveFile(source, target, file, binding) {
    const folder = dirname(source);
    const fileName = basename(target);
    if (source !== target) {
      // Create without replacing a file that appeared after the check.
      try {
        linkSync(source, target);
      } catch (error) {
        if (error.code === 'EEXIST') invalid(409);
        throw error;
      }
      try {
        db.exec('SAVEPOINT rename_worksheet');
        if (file) bind.run(file, folder, binding?.project_id ?? null, fileName);
        unlinkSync(source);
      } catch (error) {
        db.exec('ROLLBACK TO rename_worksheet; RELEASE rename_worksheet');
        unlinkSync(target);
        throw error;
      }
      db.exec('RELEASE rename_worksheet');
    }
    return { fileName, filePath: target };
  }
  function save(file, body) {
    const sql = body?.sql;
    if (typeof sql !== 'string' || sql.length > maxChars) invalid();
    const stored = location.get(file);
    if (!stored && documentKey.test(file)) {
      if (body.revision !== null) invalid(409);
      return createDocument(file, body);
    }
    if (!stored?.filename && body.revision === null && validWorksheetName(file))
      return create(file, sql, getProject(body.projectId));
    const binding = stored;
    const target = locate(file, binding);
    if (!isSqlFile(target)) invalid();
    const previous = readTarget(target);
    if (previous?.sql === sql)
      return { revision: previous.revision, filePath: target };
    if ((previous?.revision ?? null) !== body.revision) invalid(409);
    const project =
      binding?.filename || binding?.project_id
        ? null
        : getProject(body.projectId);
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
  return {
    read,
    save,
    rename,
    suggest,
    openFile,
    fileAction,
    defaultDirectory: () => destination(null, null, false),
  };
}
