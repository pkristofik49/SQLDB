import { limits } from '../shared/runtime-limits.js';
import { sqlExtensions } from '../shared/worksheet-name.js';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { join, relative, isAbsolute, sep, extname } from 'node:path';
import { hierarchyError } from './connection-hierarchy.js';

const limit = limits.previewBytes;
const textTypes = new Set([
  ...sqlExtensions,
  ...'md txt csv xml json js mjs ts vue css html yaml yml py java sh log'.split(
    ' ',
  ),
]);

function validName(name) {
  return (
    name &&
    name !== '.' &&
    name !== '..' &&
    !/[\\/\x00-\x1f:]/.test(name) &&
    !/[. ]$/.test(name) &&
    name.toLowerCase() !== '.git'
  );
}

async function resolveEntry(directory, path) {
  if (typeof path !== 'string' || path.length > 4096)
    throw hierarchyError('projects.filesUnavailable');
  const root = await realpath(directory);
  let file = root;
  for (const name of path ? path.split('/') : []) {
    if (!validName(name)) throw hierarchyError('projects.filesUnavailable');
    file = join(file, name);
    if ((await lstat(file)).isSymbolicLink())
      throw hierarchyError('projects.filesUnavailable');
  }
  const resolved = await realpath(file);
  const rel = relative(root, resolved);
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep))
    throw hierarchyError('projects.filesUnavailable');
  return resolved;
}

async function preview(file) {
  const type = extname(file).slice(1).toLowerCase();
  if (!textTypes.has(type) || !(await lstat(file)).isFile())
    throw hierarchyError('projects.filesUnsupported');
  const handle = await open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit)
      throw hierarchyError('projects.filesUnsupported');
    const data = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < stat.size) {
      const { bytesRead } = await handle.read(data, offset, stat.size - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const text = data.toString('utf8', 0, offset);
    if (text.includes('\0')) throw hierarchyError('projects.filesUnsupported');
    return { text };
  } finally {
    await handle.close();
  }
}

export async function projectFiles(directory, body, worksheets) {
  const { path = '', read = false, editor = false, action } = body;
  try {
    const file = await resolveEntry(directory, path);
    if (action) return worksheets.fileAction(file, body);
    if (editor === true) {
      if (!textTypes.has(extname(file).slice(1).toLowerCase()))
        throw hierarchyError('projects.filesUnsupported');
      return worksheets.openFile(file);
    }
    if (read === true) return await preview(file);
    const children = await readdir(file, { withFileTypes: true });
    const entries = children
      .filter(
        (item) => validName(item.name) && (item.isFile() || item.isDirectory()),
      )
      .map((item) => ({ name: item.name, folder: item.isDirectory() }));
    return { entries, directory: file };
  } catch (error) {
    if (error.status) throw error;
    throw hierarchyError('projects.filesUnavailable', 404);
  }
}
