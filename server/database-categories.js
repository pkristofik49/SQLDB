import { hierarchyError } from './connection-hierarchy.js';

export function createDatabaseCategories(db) {
  // Seed once, even if the user later removes every category.
  if (!db.prepare('PRAGMA table_info(database_categories)').get()) {
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE database_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE
      );
      INSERT INTO database_categories(name) VALUES ('DEV'),('ACC'),('PROD');
      COMMIT;
    `);
  }
  const list = () =>
    db
      .prepare(
        'SELECT CAST(id AS TEXT) id, name FROM database_categories ORDER BY id',
      )
      .all()
      .map(({ id, name }) => ({ id, name }));

  function validateCategoryId(id) {
    if (id == null || id === '') return null;
    if (!list().some((item) => item.id === id))
      throw hierarchyError('categories.missing', 404);
    return id;
  }
  function saveCategory(input, id) {
    if (id !== undefined) validateCategoryId(id);
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 80) throw hierarchyError('categories.invalid');
    if (
      list().some(
        (item) =>
          item.id !== id && item.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw hierarchyError('categories.duplicate', 409);
    if (id === undefined)
      db.prepare('INSERT INTO database_categories(name) VALUES (?)').run(name);
    else
      db.prepare('UPDATE database_categories SET name=? WHERE id=?').run(
        name,
        id,
      );
    return list();
  }
  function removeCategory(id) {
    validateCategoryId(id);
    const used = db
      .prepare(
        "SELECT 1 FROM databases WHERE json_extract(profile,'$.categoryId')=?",
      )
      .get(Number(id));
    if (used) throw hierarchyError('categories.used', 409);
    db.prepare('DELETE FROM database_categories WHERE id=?').run(id);
    return list();
  }
  return { list, validateCategoryId, saveCategory, removeCategory };
}
