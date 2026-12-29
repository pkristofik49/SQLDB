import { randomUUID } from 'node:crypto';
import { hierarchyError } from './connection-hierarchy.js';
import { checkDirectory } from './project-directory.js';

function field(value = '', max, key) {
  if (typeof value !== 'string' || value.trim().length > max)
    throw hierarchyError(key);
  return value.trim();
}

function validate(input) {
  const name = field(input?.name, 120, 'projects.invalidName');
  if (!name) throw hierarchyError('projects.invalidName');
  const patch = field(input.patch, 180, 'projects.invalidPatch');
  const jiraUrl = field(input.jiraUrl, 2048, 'projects.invalidUrl');
  if (jiraUrl) {
    const url = URL.parse(jiraUrl);
    if (
      !url ||
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw hierarchyError('projects.invalidUrl');
  }
  const ids = input.connectionIds ?? [];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string'))
    throw hierarchyError('projects.invalidConnection');
  return { name, patch, jiraUrl, connectionIds: [...new Set(ids)] };
}

export function createProjects(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      jiraUrl TEXT NOT NULL, patch TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS project_connections (
      projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      connectionId TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
      PRIMARY KEY (projectId, connectionId)
    );
  `);
  const columns = db.prepare('PRAGMA table_info(projects)').all();
  if (!columns.some((column) => column.name === 'directory'))
    db.exec(
      "ALTER TABLE projects ADD COLUMN directory TEXT NOT NULL DEFAULT ''",
    );
  const find = db.prepare('SELECT id,directory FROM projects WHERE id=?');
  const connection = db.prepare('SELECT id FROM connections WHERE id=?');
  const link = db.prepare('INSERT INTO project_connections VALUES (?, ?)');
  return {
    projectDirectory(id) {
      const project = find.get(id);
      if (!project) throw hierarchyError('projects.notFound', 404);
      return checkDirectory(project.directory);
    },
    listProjects() {
      const projects = db
        .prepare('SELECT * FROM projects ORDER BY rowid DESC')
        .all()
        .map((row) => ({ ...row, connectionIds: [] }));
      const byId = new Map(projects.map((item) => [item.id, item]));
      const links = db.prepare(
        'SELECT * FROM project_connections ORDER BY rowid',
      );
      for (const row of links.iterate())
        byId.get(row.projectId).connectionIds.push(row.connectionId);
      return projects;
    },
    saveProject(input, projectId) {
      const data = validate(input);
      const id = projectId ?? randomUUID();
      const previous = projectId ? find.get(id) : null;
      if (projectId && !previous)
        throw hierarchyError('projects.notFound', 404);
      const directory = field(
        input.directory ?? previous?.directory,
        4096,
        'projects.invalidDirectory',
      );
      data.directory =
        directory && directory !== previous?.directory
          ? checkDirectory(directory)
          : directory;
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `
          INSERT INTO projects (id, name, jiraUrl, patch, directory)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name,
            jiraUrl=excluded.jiraUrl, patch=excluded.patch,
            directory=excluded.directory
        `,
        ).run(id, data.name, data.jiraUrl, data.patch, data.directory);
        db.prepare('DELETE FROM project_connections WHERE projectId=?').run(id);
        for (const key of data.connectionIds) {
          if (!connection.get(key))
            throw hierarchyError('projects.invalidConnection');
          link.run(id, key);
        }
        db.exec('COMMIT');
        return { id, ...data };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    removeProject(id) {
      if (!db.prepare('DELETE FROM projects WHERE id=?').run(id).changes)
        throw hierarchyError('projects.notFound', 404);
      return { ok: true };
    },
  };
}
