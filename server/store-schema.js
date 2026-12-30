import { resolve } from 'node:path';
import { serializeProfile } from './profile-ids.js';

const schema = `
  CREATE TABLE IF NOT EXISTS database_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS databases (
    id INTEGER PRIMARY KEY AUTOINCREMENT, profile TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    alias TEXT UNIQUE, profile TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS credentials (
    connection_id INTEGER PRIMARY KEY
      REFERENCES connections(id) ON DELETE CASCADE,
    encrypted TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
    jiraUrl TEXT NOT NULL, patch TEXT NOT NULL,
    directory TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS project_connections (
    projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    connectionId INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
    PRIMARY KEY (projectId, connectionId)
  );
  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    connection_id INTEGER REFERENCES connections(id) ON DELETE SET NULL,
    connection_name TEXT, sql TEXT, status TEXT, duration REAL,
    row_count INTEGER, error TEXT, created_at TEXT
  );
  CREATE TABLE IF NOT EXISTS legacy_ids (
    entity TEXT NOT NULL, new_id INTEGER NOT NULL, old_id TEXT NOT NULL,
    PRIMARY KEY (entity, new_id)
  );
`;

// Children first, so that dropping the old tables cannot cascade into data
// still waiting to be copied. Names are fixed, never supplied by a client.
const tables = [
  'credentials',
  'project_connections',
  'history',
  'projects',
  'connections',
  'databases',
  'database_groups',
];

function migrate(db, vault, legacy) {
  const rows = (name) =>
    legacy.includes(name)
      ? db.prepare(`SELECT * FROM old_${name} ORDER BY rowid`).all()
      : [];
  const groups = rows('database_groups');
  const databases = rows('databases');
  const connections = rows('connections');
  const projects = rows('projects');
  // Allocate in insertion order, including forward references to proxy users.
  const index = (items) => new Map(items.map((item, i) => [item.id, i + 1]));
  const groupIds = index(groups);
  const databaseIds = index(databases);
  const userIds = index(connections);
  const projectIds = index(projects);
  function lookup(map, old) {
    if (!map.has(old)) throw new Error('Unresolved SQLDB profile reference');
    return map.get(old);
  }
  const remember = db.prepare('INSERT INTO legacy_ids VALUES (?,?,?)');
  for (const row of groups)
    db.prepare('INSERT INTO database_groups VALUES (?,?)').run(
      groupIds.get(row.id),
      row.name,
    );
  for (const row of databases) {
    const data = JSON.parse(row.profile);
    if (data.groupId != null) data.groupId = lookup(groupIds, data.groupId);
    db.prepare('INSERT INTO databases VALUES (?,?)').run(
      databaseIds.get(row.id),
      serializeProfile(data),
    );
  }
  for (const row of connections) {
    const data = JSON.parse(row.profile);
    if (data.databaseId != null)
      data.databaseId = lookup(databaseIds, data.databaseId);
    if (data.parentUserId != null)
      data.parentUserId = lookup(userIds, data.parentUserId);
    const id = userIds.get(row.id);
    const alias = row.id === 'demo-sqlite' ? row.id : null;
    db.prepare('INSERT INTO connections (id,alias,profile) VALUES (?,?,?)').run(
      id,
      alias,
      serializeProfile(data),
    );
    if (!alias) remember.run('connections', id, row.id);
  }
  for (const row of rows('credentials')) {
    const id = lookup(userIds, row.connection_id);
    const secret = vault.decrypt(row.connection_id, row.encrypted);
    const encrypted = vault.encrypt(String(id), secret, false);
    if (vault.decrypt(String(id), encrypted) !== secret)
      throw new Error('SQLDB credential migration failed');
    db.prepare('INSERT INTO credentials VALUES (?,?)').run(id, encrypted);
  }
  for (const row of projects) {
    const id = projectIds.get(row.id);
    db.prepare('INSERT INTO projects VALUES (?,?,?,?,?)').run(
      id,
      row.name,
      row.jiraUrl,
      row.patch,
      row.directory ?? '',
    );
    remember.run('projects', id, row.id);
  }
  for (const row of rows('project_connections'))
    db.prepare('INSERT INTO project_connections VALUES (?,?)').run(
      lookup(projectIds, row.projectId),
      lookup(userIds, row.connectionId),
    );
  const history = db.prepare(`
    INSERT INTO history VALUES (NULL,?,?,?,?,?,?,?,?)
  `);
  for (const row of rows('history'))
    history.run(
      userIds.get(row.connection_id) ?? null,
      row.connection_name,
      row.sql,
      row.status,
      row.duration,
      row.row_count,
      row.error,
      row.created_at,
    );
  for (const name of legacy) {
    const count = (table) =>
      db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
    if (count(name) !== count('old_' + name))
      throw new Error('SQLDB migration count mismatch: ' + name);
    db.exec(`DROP TABLE old_${name}`);
  }
}

export function prepareStore(db, directory, vault) {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL');
  const legacy = tables.filter((name) =>
    db
      .prepare(`PRAGMA table_info(${name})`)
      .all()
      .some((column) => column.pk && column.type.toUpperCase() === 'TEXT'),
  );
  if (!legacy.length) {
    db.exec(schema);
    return;
  }
  const backup = resolve(directory, `sqldb-before-ids-${Date.now()}.sqlite`);
  db.prepare('VACUUM INTO ?').run(backup);
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const name of legacy)
      db.exec(`ALTER TABLE ${name} RENAME TO old_${name}`);
    db.exec(schema);
    migrate(db, vault, legacy);
    if (
      db.prepare('PRAGMA foreign_key_check').get() ||
      db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok'
    )
      throw new Error('SQLDB integrity check failed');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
