import { hierarchyError } from './connection-hierarchy.js';
import { checkDirectory } from './project-directory.js';
import { checkGitUrl, checkGitKey } from './project-git.js';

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

export function createProjects(db, connectionKey) {
  const columns = db.prepare('PRAGMA table_info(projects)').all();
  for (const key of ['gitUrl', 'gitDirectory', 'gitKey'])
    if (!columns.some((column) => column.name === key))
      db.exec(
        `ALTER TABLE projects ADD COLUMN ${key} TEXT NOT NULL DEFAULT ''`,
      );
  const find = db.prepare('SELECT * FROM projects WHERE id=?');
  const connection = db.prepare('SELECT id FROM connections WHERE id=?');
  const link = db.prepare('INSERT INTO project_connections VALUES (?, ?)');
  function projectRepository(id) {
    const project = find.get(id);
    if (!project) throw hierarchyError('projects.notFound', 404);
    return project;
  }
  return {
    projectRepository,
    projectDirectory(id, git = false) {
      const project = projectRepository(id);
      return checkDirectory(git ? project.gitDirectory : project.directory);
    },
    listProjects() {
      const projects = db
        .prepare('SELECT * FROM projects ORDER BY rowid DESC')
        .all()
        .map((row) => ({ ...row, id: String(row.id), connectionIds: [] }));
      const byId = new Map(projects.map((item) => [item.id, item]));
      const links = db.prepare(`
        SELECT p.projectId, coalesce(c.alias, CAST(c.id AS TEXT)) connectionId
        FROM project_connections p JOIN connections c ON c.id=p.connectionId
        ORDER BY p.rowid
      `);
      for (const row of links.iterate())
        byId.get(String(row.projectId)).connectionIds.push(row.connectionId);
      return projects;
    },
    saveProject(input, projectId) {
      const data = validate(input);
      const previous = projectId ? find.get(projectId) : null;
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
      data.gitUrl = field(
        input.gitUrl ?? previous?.gitUrl,
        2048,
        'projects.invalidGitUrl',
      );
      if (data.gitUrl) checkGitUrl(data.gitUrl);
      const key = field(
        input.gitKey ?? previous?.gitKey,
        4096,
        'projects.invalidGitKey',
      );
      data.gitKey =
        !data.gitUrl || /^https?:/i.test(data.gitUrl)
          ? ''
          : key === previous?.gitKey
            ? key
            : checkGitKey(key);
      const gitDirectory = field(
        input.gitDirectory ?? previous?.gitDirectory,
        4096,
        'projects.invalidDirectory',
      );
      data.gitDirectory =
        gitDirectory && gitDirectory !== previous?.gitDirectory
          ? checkDirectory(gitDirectory)
          : gitDirectory;
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = db
          .prepare(
            `
          INSERT INTO projects
            (id, name, jiraUrl, patch, directory, gitUrl, gitDirectory, gitKey)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name,
            jiraUrl=excluded.jiraUrl, patch=excluded.patch,
            directory=excluded.directory, gitUrl=excluded.gitUrl,
            gitDirectory=excluded.gitDirectory, gitKey=excluded.gitKey
          RETURNING id
        `,
          )
          .get(
            projectId ?? null,
            data.name,
            data.jiraUrl,
            data.patch,
            data.directory,
            data.gitUrl,
            data.gitDirectory,
            data.gitKey,
          );
        const id = String(row.id);
        db.prepare('DELETE FROM project_connections WHERE projectId=?').run(id);
        for (const account of data.connectionIds) {
          const key = connectionKey(account);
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
