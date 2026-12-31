import { registerActivityHistory } from './activity-routes.js';
import { projectFiles } from './project-files.js';
import {
  cloneRepository,
  testRepository,
  repositoryBranch,
  switchRepository,
} from './project-git.js';
import { registerHierarchy, closeRelated } from './hierarchy-routes.js';
import { listOracleTnsAliases } from './oracle-tns.js';
import {
  createDirectory,
  listDirectories,
  openDirectory,
} from './project-directory.js';
import { translate } from '../shared/i18n.js';
import {
  normalizeDefinitionOptions,
  definitionCapabilities,
} from '../shared/definition-options.js';
import express from 'express';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { validateProfile } from './store.js';
import { readVersion } from './version.js';
import {
  validateCredentialOptions,
  sameCredentialTarget,
} from './credentials.js';

export function createApp(store, sessions, { serveStatic = true } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    let hostname;
    try {
      hostname = new URL(`http://${req.headers.host}`).hostname;
    } catch {}
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname))
      return res
        .status(403)
        .json({ error: translate('cs', 'error.localhostOnly') });
    if (req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store');
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`)
        return res.status(403).json({ error: translate('cs', 'error.origin') });
      if (req.headers['sec-fetch-site'] === 'cross-site')
        return res.status(403).json({ error: translate('cs', 'error.origin') });
      if (
        !['GET', 'HEAD'].includes(req.method) &&
        req.headers['content-type']?.split(';')[0] !== 'application/json'
      )
        return res.status(415).json({ error: translate('cs', 'error.json') });
    }
    next();
  });
  app.use('/api/worksheet-files', express.json({ limit: '24mb' }));
  app.use(express.json({ limit: '256kb' }));
  app.get('/api/worksheet-files/:file', (req, res) => {
    const data = store.worksheets.read(req.params.file);
    if (!data)
      return res.status(404).json({
        error: translate('cs', 'workspace.loadFailed'),
      });
    res.json(data);
  });
  app.put('/api/worksheet-files/:file', (req, res) =>
    res.json(store.worksheets.save(req.params.file, req.body)),
  );
  app.get('/api/health', async (req, res) =>
    res.json({ ok: true, ...(await readVersion()) }),
  );
  app.get('/api/connections', (req, res) => res.json(store.list()));
  app.get('/api/settings', (req, res) => res.json(store.getSettings()));
  for (const [path, library] of [
    ['/api/themes', store],
    ['/api/palettes', store.palettes],
  ]) {
    app.get(path, (req, res) => res.json(library.themes()));
    app.post(path, (req, res) =>
      res.status(201).json(library.saveTheme(req.body)),
    );
    app.put(path + '/:id', (req, res) =>
      res.json(library.saveTheme(req.body, req.params.id)),
    );
    app.delete(path + '/:id', (req, res) =>
      res.json(library.deleteTheme(req.params.id)),
    );
  }
  app.get('/api/legacy-ids', (req, res) => res.json(store.legacyIds()));
  app.put('/api/settings/:name', (req, res) =>
    res.json(store.saveSetting(req.params.name, req.body?.value)),
  );
  registerHierarchy(app, store, sessions);
  app.get('/api/projects', (req, res) => res.json(store.listProjects()));
  app.post('/api/projects/directories', async (req, res) =>
    res.json(await listDirectories(req.body?.path, req.body?.keys === true)),
  );
  app.post('/api/projects/test-git', async (req, res) =>
    res.json(await testRepository(req.body)),
  );
  app.post('/api/projects/directories/create', async (req, res) =>
    res.status(201).json(await createDirectory(req.body?.path, req.body?.name)),
  );
  app.post('/api/projects/:id/files', async (req, res) => {
    const root = store.projectDirectory(req.params.id, req.body?.git === true);
    res.json(await projectFiles(root, req.body ?? {}));
  });
  app.post('/api/projects/:id/open-directory', async (req, res) => {
    await openDirectory(
      store.projectDirectory(req.params.id, req.body?.git === true),
    );
    res.json({ ok: true });
  });
  app.get('/api/projects/:id/git-branch', async (req, res) => {
    res.json(await repositoryBranch(store.projectRepository(req.params.id)));
  });
  app.post('/api/projects/:id/git-switch', async (req, res) => {
    const project = store.projectRepository(req.params.id);
    res.json(await switchRepository(project, req.body));
  });
  app.post('/api/projects/:id/clone', async (req, res) => {
    const project = store.projectRepository(req.params.id);
    res.json(await cloneRepository(project, req.body));
  });
  app.post('/api/projects', (req, res) =>
    res.status(201).json(store.saveProject(req.body)),
  );
  app.put('/api/projects/:id', (req, res) =>
    res.json(store.saveProject(req.body, req.params.id)),
  );
  app.delete('/api/projects/:id', (req, res) =>
    res.json(store.removeProject(req.params.id)),
  );
  app.post('/api/oracle/tns-aliases', async (req, res) =>
    res.json(await listOracleTnsAliases(req.body)),
  );
  app.post('/api/connections', (req, res) =>
    res.status(201).json(
      store.save(
        // Keep the original API's default for older clients.
        validateProfile({
          autoCommit: req.body.readOnly === false,
          ...req.body,
        }),
        validateCredentialOptions(req.body),
      ),
    ),
  );
  app.put('/api/connections/:id', (req, res) => {
    const previous = store.get(req.params.id);
    if (!previous)
      return res
        .status(404)
        .json({ error: translate('cs', 'error.connectionMissing') });
    const profile = validateProfile(
      { autoCommit: previous.autoCommit, ...req.body },
      req.params.id,
    );
    const saved = store.save(profile, validateCredentialOptions(req.body));
    closeRelated(store, sessions, profile.id);
    res.json(saved);
  });
  app.delete('/api/connections/:id', (req, res) => {
    const affectedIds = closeRelated(store, sessions, req.params.id);
    store.remove(req.params.id);
    res.json({ ok: true, affectedIds });
  });
  app.post('/api/connections/:id/connect', async (req, res) => {
    const profile = store.get(req.params.id);
    if (!profile)
      return res
        .status(404)
        .json({ error: translate('cs', 'error.connectionMissing') });
    const options = validateCredentialOptions(req.body);
    const password =
      options.password ??
      (profile.type === 'sqlite' ? undefined : store.getPassword(profile.id)) ??
      '';
    const sessionId = await sessions.open(profile, password);
    try {
      const current = store.get(profile.id);
      if (
        !sameCredentialTarget(current, profile) ||
        current.readOnly !== profile.readOnly ||
        current.autoCommit !== profile.autoCommit
      ) {
        const error = new Error(translate('cs', 'error.connectionChanged'));
        error.status = 409;
        throw error;
      }
      const saved =
        options.savePassword === undefined
          ? current
          : store.saveCredentials(current.id, {
              savePassword: options.savePassword,
              password,
            });
      res.json({ sessionId, profile: saved });
    } catch (error) {
      await sessions.close(sessionId);
      throw error;
    }
  });
  app.delete('/api/sessions/:id', async (req, res) => {
    await sessions.close(req.params.id);
    res.json({ ok: true });
  });
  app.get('/api/sessions/:id/activity', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session)
      return res.status(410).json({ error: translate('cs', 'error.expired') });
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    let unsubscribe = () => {},
      heartbeat;
    const cleanup = () => {
      unsubscribe();
      clearInterval(heartbeat);
    };
    res.on('close', cleanup);
    unsubscribe = session.activity.subscribe((snapshot) => {
      if (res.destroyed) return;
      res.write(`event: activity\ndata: ${JSON.stringify(snapshot)}\n\n`);
      if (snapshot.closed) res.end();
    });
    heartbeat = setInterval(() => {
      if (!res.destroyed) res.write(': keep-alive\n\n');
    }, 15000);
    heartbeat.unref();
  });
  app.get('/api/sessions/:id/schemas', async (req, res) =>
    res.json(
      await sessions.call(
        req.params.id,
        'schemas',
        req.query.includeCurrent === '1',
      ),
    ),
  );
  app.post('/api/sessions/:id/utplsql', async (req, res) =>
    res.json(await sessions.call(req.params.id, 'utplsql', req.body)),
  );
  app.post('/api/sessions/:id/compare', async (req, res) =>
    res.json(await sessions.call(req.params.id, 'compare', req.body)),
  );
  app.get('/api/sessions/:id/objects', async (req, res) => {
    const { schema, type } = req.query;
    if (
      schema !== undefined &&
      (typeof schema !== 'string' || !schema.trim() || schema.length > 128)
    )
      return res.status(400).json({
        error: translate('cs', 'error.invalidSchema'),
      });
    if (
      type !== undefined &&
      (typeof type !== 'string' || !type.trim() || type.length > 128)
    )
      return res.status(400).json({
        error: translate('cs', 'error.invalidObject'),
      });
    res.json(await sessions.call(req.params.id, 'objects', schema, type));
  });
  registerActivityHistory(app, sessions);
  app.post('/api/sessions/:id/object-action', async (req, res) => {
    res.json(await sessions.call(req.params.id, 'objectAction', req.body));
  });
  app.post('/api/sessions/:id/monitor', async (req, res) =>
    res.json(await sessions.call(req.params.id, 'monitor', req.body ?? {})),
  );
  app.post('/api/sessions/:id/details', async (req, res) => {
    const object = req.body;
    if (
      !object ||
      !['schema', 'name', 'type'].every((k) => typeof object[k] === 'string')
    )
      return res
        .status(400)
        .json({ error: translate('cs', 'error.invalidObject') });
    if (
      object.view !== undefined &&
      (!['structure', 'definition', 'triggers', 'indexes'].includes(
        object.view,
      ) ||
        (['triggers', 'indexes'].includes(object.view) &&
          object.type !== 'TABLE'))
    )
      return res
        .status(400)
        .json({ error: translate('cs', 'error.invalidObjectView') });
    let options;
    if (object.definitionOptions !== undefined) {
      try {
        options = normalizeDefinitionOptions(object.definitionOptions);
        const session = sessions.get(req.params.id);
        const supported = session
          ? definitionCapabilities(session.profile.type, object.type)
          : [];
        if (
          object.view !== 'definition' ||
          (session &&
            (!supported.length ||
              Object.keys(object.definitionOptions).some(
                (key) => !supported.includes(key),
              )))
        )
          throw new Error('Unsupported definition options');
      } catch {
        return res.status(400).json({
          error: translate('cs', 'error.invalidDefinitionOptions'),
        });
      }
    }
    res.json(
      await sessions.call(
        req.params.id,
        'details',
        { schema: object.schema, name: object.name, type: object.type },
        object.view,
        options,
      ),
    );
  });
  function validWorksheet(id) {
    return Number.isSafeInteger(id) && id > 0;
  }
  app.post('/api/sessions/:id/export-key', async (req, res) => {
    const { name, schema, worksheetId } = req.body ?? {};
    if (
      !name ||
      ![name, schema].every((v) => typeof v === 'string' && v.length <= 256) ||
      (worksheetId !== undefined && !validWorksheet(worksheetId))
    )
      return res
        .status(400)
        .json({ error: translate('cs', 'error.invalidObject') });
    const table = { name, schema };
    res.json(
      await sessions.call(req.params.id, 'exportKey', table, worksheetId),
    );
  });
  app.delete('/api/sessions/:id/worksheets/:worksheetId', async (req, res) => {
    const id = Number(req.params.worksheetId);
    if (!validWorksheet(id)) return res.sendStatus(400);
    await sessions.call(req.params.id, 'releaseWorksheet', id);
    res.json({ ok: true });
  });
  async function runQuery(req, res, exportAll = false) {
    const { sql, limit = 1000, worksheetId, autoCommit } = req.body;
    const { serverOutput } = req.body;
    if (
      (serverOutput !== undefined && typeof serverOutput !== 'boolean') ||
      (worksheetId !== undefined && !validWorksheet(worksheetId)) ||
      (autoCommit !== undefined &&
        (typeof autoCommit !== 'boolean' || worksheetId === undefined))
    )
      return res
        .status(400)
        .json({ error: translate('cs', 'editor.invalidWindow') });
    if (typeof sql !== 'string' || !sql.trim() || sql.length > 200000)
      return res.status(400).json({ error: translate('cs', 'error.sqlSize') });
    if (!exportAll && (!Number.isInteger(limit) || limit < 1 || limit > 10000))
      return res.status(400).json({ error: translate('cs', 'error.rowLimit') });
    const session = sessions.get(req.params.id);
    if (!session)
      return res.status(410).json({ error: translate('cs', 'error.expired') });
    const start = performance.now();
    try {
      const result = exportAll
        ? await sessions.call(req.params.id, 'exportRows', sql, worksheetId)
        : await sessions.call(
            req.params.id,
            'execute',
            sql,
            limit,
            worksheetId,
            autoCommit,
            serverOutput,
          );
      const duration = Math.round((performance.now() - start) * 10) / 10;
      const log = store.log({
        connectionId: session.profile.id,
        connectionName: session.profile.name,
        sql,
        status: 'success',
        duration,
        rowCount: result.rowCount,
      });
      res.json({ ...result, duration, log });
    } catch (error) {
      const duration = Math.round((performance.now() - start) * 10) / 10;
      const log = store.log({
        connectionId: session.profile.id,
        connectionName: session.profile.name,
        sql,
        status: 'error',
        duration,
        error: error.message,
      });
      res
        .status(error.status || (!sessions.get(req.params.id) ? 410 : 400))
        .json({
          error: error.message,
          log,
          dbmsOutput: error.dbmsOutput,
          transactionActive: error.transactionActive,
        });
    }
  }
  app.post('/api/sessions/:id/query', (req, res) => runQuery(req, res));
  app.post('/api/sessions/:id/export', (req, res) => runQuery(req, res, true));
  app.get('/api/history', (req, res) => res.json(store.history()));
  app.delete('/api/history', (req, res) => {
    store.clearHistory();
    res.json({ ok: true });
  });
  if (serveStatic && existsSync(resolve('dist/index.html'))) {
    app.use(
      express.static(resolve('dist'), {
        setHeaders(res, path) {
          if (path.endsWith('.html') || path.endsWith('sw.js'))
            res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    app.get('/{*path}', (req, res, next) =>
      req.path.startsWith('/api/')
        ? next()
        : res.sendFile(resolve('dist/index.html')),
    );
  }
  app.use('/api', (req, res) =>
    res.status(404).json({ error: translate('cs', 'error.endpoint') }),
  );
  app.use((error, req, res, next) => {
    if (!res.headersSent)
      res
        .status(error.status || 400)
        .json({ error: error.message || translate('cs', 'error.failed') });
  });
  return app;
}
