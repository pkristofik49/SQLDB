import { hierarchyError } from './connection-hierarchy.js';

export function createDatabaseGroups(db, hierarchy) {
  const listGroups = () =>
    db
      .prepare(
        'SELECT CAST(id AS TEXT) id,name FROM database_groups ORDER BY rowid',
      )
      .all();
  const get = (id) =>
    /^[1-9]\d*$/.test(id) &&
    db.prepare('SELECT id,name FROM database_groups WHERE id=?').get(id);
  function validateGroupId(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !get(value))
      throw hierarchyError('groups.notFound', 404);
    return value;
  }
  return {
    listGroups,
    validateGroupId,
    saveGroup(input, id, updating = false) {
      if (updating && !get(id)) throw hierarchyError('groups.notFound', 404);
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (!name || name.length > 80) throw hierarchyError('groups.invalidName');
      if (
        listGroups().some(
          (group) =>
            group.id !== id &&
            group.name.toLocaleLowerCase('cs') === name.toLocaleLowerCase('cs'),
        )
      )
        throw hierarchyError('groups.duplicate');
      const row = db
        .prepare(
          'INSERT INTO database_groups VALUES (?,?) ON CONFLICT(id) ' +
            'DO UPDATE SET name=excluded.name RETURNING id',
        )
        .get(id ?? null, name);
      return { group: { id: String(row.id), name }, affectedIds: [] };
    },
    moveDatabase(id, groupId) {
      const database = hierarchy.database(id);
      if (!database) throw hierarchyError('error.connectionMissing', 404);
      const result = hierarchy.writeDatabase({
        ...database,
        groupId: validateGroupId(groupId),
      });
      return { database: result, affectedIds: [] };
    },
    removeGroup(id) {
      if (!get(id)) throw hierarchyError('groups.notFound', 404);
      db.exec('BEGIN');
      try {
        for (const database of hierarchy.databases()) {
          if (database.groupId === id)
            hierarchy.writeDatabase({ ...database, groupId: null });
        }
        db.prepare('DELETE FROM database_groups WHERE id=?').run(id);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return { affectedIds: [] };
    },
  };
}
