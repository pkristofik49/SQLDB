import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hierarchyError } from '../connection-hierarchy.js';
// Opening the file alone does not verify its SQLite header.
export function verifySession(sessions, id) {
  return sessions.call(id, 'execute', 'SELECT 1 FROM sqlite_schema LIMIT 1', 1);
}

async function sqlite(filename) {
  const file = resolve(filename);
  let db;
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size < 100) return 'invalid';
    db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
    db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get();
    return 'valid';
  } catch (e) {
    if (e.code === 'ENOENT') return 'missing';
    if ([11, 26].includes(e.errcode)) return 'invalid';
    throw hierarchyError('error.sqliteUnreadable');
  } finally {
    db?.close();
  }
}
export async function testConnection(profile) {
  return { method: 'sqlite', status: await sqlite(profile.filename) };
}
