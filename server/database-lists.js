import { hierarchyError } from './connection-hierarchy.js';
import { listDefaults } from '../shared/settings-defaults.js';

export function createDatabaseLists(db) {
  return {
    categories: createList(
      db,
      'categories',
      'categoryId',
      listDefaults.databaseCategories,
    ),
    locations: createList(
      db,
      'locations',
      'locationId',
      listDefaults.databaseLocations,
    ),
  };
}

function createList(db, key, field, defaults) {
  const table = 'database_' + key;
  // Seed only when creating the table, even if users remove every entry.
  if (!db.prepare(`PRAGMA table_info(${table})`).get()) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`CREATE TABLE ${table} (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE
      )`);
      const insert = db.prepare(`INSERT INTO ${table}(name) VALUES (?)`);
      for (const name of defaults) insert.run(name);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const list = () =>
    db
      .prepare(
        `SELECT CAST(id AS TEXT) id, name FROM ${table} ORDER BY ${table}.id`,
      )
      .all()
      .map(({ id, name }) => ({ id, name }));

  function validate(id) {
    if (id == null || id === '') return null;
    if (!list().some((item) => item.id === id))
      throw hierarchyError(key + '.missing', 404);
    return id;
  }
  function save(input, id) {
    if (id !== undefined) validate(id);
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 80) throw hierarchyError(key + '.invalid');
    if (
      list().some(
        (item) =>
          item.id !== id && item.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw hierarchyError(key + '.duplicate', 409);
    if (id === undefined)
      db.prepare(`INSERT INTO ${table}(name) VALUES (?)`).run(name);
    else db.prepare(`UPDATE ${table} SET name=? WHERE id=?`).run(name, id);
    return list();
  }
  function remove(id) {
    validate(id);
    const used = db
      .prepare('SELECT 1 FROM databases WHERE json_extract(profile,?)=?')
      .get('$.' + field, Number(id));
    if (used) throw hierarchyError(key + '.used', 409);
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    return list();
  }
  return { list, validate, save, remove };
}
