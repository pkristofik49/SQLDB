import { translate } from '../shared/i18n.js';
import express from 'express';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { validateProfile } from './store.js';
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
  app.use(express.json({ limit: '256kb' }));
  app.get('/api/health', (req, res) =>
    res.json({ ok: true, version: '1.0.0' }),
  );
  app.get('/api/connections', (req, res) => res.json(store.list()));
  app.post('/api/connections', (req, res) =>
    res
      .status(201)
      .json(
        store.save(
          validateProfile(req.body),
          validateCredentialOptions(req.body),
        ),
      ),
  );
  app.put('/api/connections/:id', (req, res) => {
    if (!store.get(req.params.id))
      return res
        .status(404)
        .json({ error: translate('cs', 'error.connectionMissing') });
    const profile = validateProfile(req.body, req.params.id);
    const saved = store.save(profile, validateCredentialOptions(req.body));
    sessions.closeProfile(profile.id);
    res.json(saved);
  });
  app.delete('/api/connections/:id', (req, res) => {
    sessions.closeProfile(req.params.id);
    store.remove(req.params.id);
    res.json({ ok: true });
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
      if (!sameCredentialTarget(current, profile)) {
        const error = new Error(translate('cs', 'error.connectionChanged'));
        error.status = 409;
        throw error;
      }
      const saved =
        options.savePassword === undefined
          ? current
          : store.save(current, {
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
  app.get('/api/sessions/:id/objects', async (req, res) =>
    res.json(await sessions.call(req.params.id, 'objects')),
  );
  app.get('/api/sessions/:id/activity/history', (req, res) => {
    const activity = sessions.getActivity(req.params.id);
    if (!activity)
      return res
        .status(410)
        .json({ error: translate('cs', 'error.activityHistoryExpired') });
    const before =
        req.query.before === undefined ? Infinity : Number(req.query.before),
      limit = req.query.limit === undefined ? 100 : Number(req.query.limit);
    const search = req.query.search ?? '',
      source = req.query.source ?? 'all';
    if (
      (before !== Infinity && (!Number.isSafeInteger(before) || before < 1)) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      typeof search !== 'string' ||
      search.length > 2000 ||
      !['all', 'user', 'internal'].includes(source)
    )
      return res
        .status(400)
        .json({ error: translate('cs', 'error.activityHistoryFilter') });
    res.json(activity.history({ before, limit, search, source }));
  });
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
    res.json(
      await sessions.call(
        req.params.id,
        'details',
        { schema: object.schema, name: object.name, type: object.type },
        object.view,
      ),
    );
  });
  app.post('/api/sessions/:id/query', async (req, res) => {
    const { sql, limit = 1000 } = req.body;
    if (typeof sql !== 'string' || !sql.trim() || sql.length > 200000)
      return res.status(400).json({ error: translate('cs', 'error.sqlSize') });
    if (!Number.isInteger(limit) || limit < 1 || limit > 10000)
      return res.status(400).json({ error: translate('cs', 'error.rowLimit') });
    const session = sessions.get(req.params.id);
    if (!session)
      return res.status(410).json({ error: translate('cs', 'error.expired') });
    const start = performance.now();
    try {
      const result = await sessions.call(req.params.id, 'execute', sql, limit);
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
        .json({ error: error.message, log });
    }
  });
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
