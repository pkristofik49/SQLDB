import { randomUUID } from 'node:crypto';
import { hierarchyError } from './connection-hierarchy.js';
import { checkDirectory } from './project-directory.js';

export function createFileLocations(db) {
  // Only user-added roots belong here. SQLDB follows the editor settings.
  db.exec(
    'CREATE TABLE IF NOT EXISTS manual_file_locations (' +
      'id TEXT PRIMARY KEY, name TEXT NOT NULL, ' +
      'name_key TEXT NOT NULL UNIQUE, path TEXT NOT NULL)',
  );
  const list = db.prepare(
    'SELECT id, name, path FROM manual_file_locations ORDER BY rowid',
  );
  const find = db.prepare('SELECT path FROM manual_file_locations WHERE id=?');
  const insert = db.prepare(
    'INSERT INTO manual_file_locations (id, name, name_key, path) ' +
      'VALUES (?, ?, ?, ?) ON CONFLICT(name_key) DO NOTHING',
  );
  const remove = db.prepare('DELETE FROM manual_file_locations WHERE id=?');
  return {
    list: () => list.all(),
    add(input) {
      const name = typeof input?.name === 'string' ? input.name.trim() : '';
      if (!name || name.length > 120 || /[\x00-\x1f]/.test(name))
        throw hierarchyError('fileLocations.invalidName');
      const key = name.normalize().toLowerCase();
      const path = checkDirectory(input.path);
      const id = randomUUID();
      if (key === 'sqldb' || !insert.run(id, name, key, path).changes)
        throw hierarchyError('fileLocations.duplicate', 409);
      return { id, name, path };
    },
    directory(id) {
      const row = find.get(id);
      if (!row) throw hierarchyError('fileLocations.missing', 404);
      return checkDirectory(row.path);
    },
    remove(id) {
      if (!remove.run(id).changes)
        throw hierarchyError('fileLocations.missing', 404);
    },
  };
}
