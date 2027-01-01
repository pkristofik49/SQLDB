import { DatabaseSync } from 'node:sqlite';
import { closeSync, existsSync, openSync, unlinkSync } from 'node:fs';
import { basename, isAbsolute } from 'node:path';
import { hierarchyError } from '../connection-hierarchy.js';

export function createSqliteFile(filename) {
  const name = basename(filename);
  if (
    !isAbsolute(filename) ||
    !name ||
    name === '.' ||
    name === '..' ||
    /[\\/]$|[\0\r\n]/.test(filename) ||
    (process.platform === 'win32' &&
      (!/^[a-z]:[\\/]/i.test(filename) ||
        /[<>:"|?*]|[.]$/.test(filename.slice(2)) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)))
  )
    throw hierarchyError('error.sqliteNewPath');

  // Never reuse a previous database's recovery files.
  if (['-journal', '-wal', '-shm'].some((ext) => existsSync(filename + ext)))
    throw hierarchyError('error.sqliteExists', 409);

  let created = false;
  try {
    const fd = openSync(filename, 'wx', 0o600);
    created = true;
    closeSync(fd);
    const db = new DatabaseSync(filename);
    try {
      // Write the SQLite header even before the first table is created.
      db.exec('PRAGMA user_version = 0');
    } finally {
      db.close();
    }
    return () => unlinkSync(filename);
  } catch (error) {
    if (created) unlinkSync(filename);
    if (error.code === 'EEXIST')
      throw hierarchyError('error.sqliteExists', 409);
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR')
      throw hierarchyError('error.sqliteParent');
    throw hierarchyError('error.sqliteCreate');
  }
}
