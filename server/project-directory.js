import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { mkdir, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, normalize, parse } from 'node:path';
import { hierarchyError } from './connection-hierarchy.js';

const windows = process.platform === 'win32';
const systemRoot = process.env.SystemRoot || 'C:\\Windows';

export function localPath(path) {
  if (
    typeof path !== 'string' ||
    path.length > 4096 ||
    !isAbsolute(path) ||
    /[\0\r\n]/.test(path) ||
    (windows && !/^[a-z]:[\\/]/i.test(path))
  )
    throw hierarchyError('projects.invalidDirectory');
  return normalize(path);
}

export function checkDirectory(path) {
  const directory = localPath(path);
  try {
    if (statSync(directory).isDirectory()) return directory;
  } catch {
    // Missing folders and inaccessible drives have the same UI recovery.
  }
  throw hierarchyError('projects.invalidDirectory');
}

export async function listDirectories(path = '', keys = false, files = false) {
  if (path === '') {
    // Local servers can run with a restricted or network home folder.
    const home = homedir();
    if (home) {
      try {
        if (keys) {
          try {
            return await listDirectories(join(home, '.ssh'), true);
          } catch {
            // The user may keep keys outside the default folder.
          }
        }
        return await listDirectories(home, keys, files);
      } catch {
        // Only fall back for the starting location, never for a typed path.
      }
    }
    path = process.cwd();
  }
  const directory = localPath(path);
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    throw hierarchyError('projects.invalidDirectory');
  }
  const root = parse(directory).root;
  const folders = entries
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({ name, path: join(directory, name) }));
  const result = { directory, root, parent: dirname(directory), folders };
  if (keys || files)
    result.files = entries
      .filter(
        (entry) => entry.isFile() && (!keys || !/\.pub$/i.test(entry.name)),
      )
      .map(({ name }) => ({ name, path: join(directory, name) }));
  return result;
}

export async function createDirectory(parent, name) {
  const base = localPath(parent);
  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 255 ||
    /[\\/\x00-\x1f]/.test(name) ||
    name === '.' ||
    name === '..' ||
    name.trim() !== name ||
    (windows && (/[<>:"|?*]|[.]$/.test(name) || reserved.test(name)))
  )
    throw hierarchyError('projects.invalidFolderName');

  const directory = localPath(join(base, name));
  try {
    await mkdir(directory);
  } catch (error) {
    if (error.code === 'EEXIST')
      throw hierarchyError('projects.folderExists', 409);
    if (['EACCES', 'EPERM', 'EROFS'].includes(error.code))
      throw hierarchyError('projects.folderDenied', 403);
    if (['EINVAL', 'ENAMETOOLONG'].includes(error.code))
      throw hierarchyError('projects.invalidFolderName');
    throw hierarchyError('projects.folderFailed');
  }
  return { directory };
}

export function openDirectory(directory) {
  const file = windows
    ? join(systemRoot, 'explorer.exe')
    : process.platform === 'darwin'
      ? '/usr/bin/open'
      : 'xdg-open';
  return new Promise((resolve, reject) => {
    const child = spawn(file, [directory], { stdio: 'ignore' });
    child.once('error', () => reject(hierarchyError('projects.openFailed')));
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
