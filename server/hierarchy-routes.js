import {
  sameCredentialTarget,
  validateCredentialOptions,
} from './credentials.js';
import { hierarchyError } from './connection-hierarchy.js';

export function requireLocalOrigin(req) {
  // The global API guard also checks the exact Origin against Host.
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
  if (
    !local.includes(req.socket.remoteAddress) ||
    !req.get('origin') ||
    req.get('sec-fetch-site') !== 'same-origin'
  )
    throw hierarchyError('error.origin', 403);
}

export function closeRelated(store, sessions, id) {
  const ids = store.relatedIds(id);
  for (const child of ids) sessions.closeProfile(child);
  return ids;
}
export function registerHierarchy(app, store, sessions) {
  for (const [key, save, remove] of [
    ['categories', store.saveCategory, store.removeCategory],
    ['locations', store.saveLocation, store.removeLocation],
  ]) {
    const path = '/api/settings/database-' + key;
    app.post(path, (req, res) => res.status(201).json(save(req.body)));
    app.put(path + '/:id', (req, res) =>
      res.json(save(req.body, req.params.id)),
    );
    app.delete(path + '/:id', (req, res) => res.json(remove(req.params.id)));
  }
  app.get('/api/database-groups', (req, res) => res.json(store.listGroups()));
  app.post('/api/database-groups', (req, res) =>
    res.status(201).json(store.saveGroup(req.body)),
  );
  app.put('/api/database-groups/:id', (req, res) =>
    res.json(store.saveGroup(req.body, req.params.id, true)),
  );
  app.delete('/api/database-groups/:id', (req, res) =>
    res.json(store.removeGroup(req.params.id)),
  );
  app.patch('/api/databases/:id/group', (req, res) =>
    res.json(store.moveDatabase(req.params.id, req.body.groupId)),
  );
  app.get('/api/databases', (req, res) => res.json(store.listDatabases()));
  function connected(id) {
    if (!store.listDatabases().some((item) => item.id === id))
      throw hierarchyError('error.connectionMissing', 404);
    return sessions.hasDatabase?.(id) ?? false;
  }
  app.get('/api/databases/:id/status', (req, res) => {
    res.json({ connected: connected(req.params.id) });
  });
  app.post('/api/databases', (req, res) =>
    res.status(201).json(store.saveDatabase(req.body)),
  );
  app.put('/api/databases/:id', (req, res) => {
    const id = req.params.id;
    const active = connected(id);
    const result = store.saveDatabase(req.body, id, active);
    if (active) sessions.refreshDatabase(id, store.list());
    for (const userId of result.affectedIds) sessions.closeProfile(userId);
    res.json(result);
  });
  app.delete('/api/databases/:id', (req, res) => {
    if (connected(req.params.id))
      throw hierarchyError('hierarchy.disconnectFirst', 409);
    const affectedIds = store.removeDatabase(req.params.id);
    for (const id of affectedIds) sessions.closeProfile(id);
    res.json({ affectedIds });
  });
  app.post('/api/databases/:id/users', (req, res) => {
    const profile = store.saveUser(
      req.params.id,
      req.body,
      undefined,
      validateCredentialOptions(req.body),
    );
    res.status(201).json({ profile, affectedIds: [] });
  });
  app.post('/api/databases/:id/users/:userId/reveal-password', (req, res) => {
    requireLocalOrigin(req);
    const user = store.get(req.params.userId);
    if (
      !user?.hasSavedPassword ||
      user.parentUserId ||
      user.databaseId !== req.params.id ||
      !sameCredentialTarget(user, req.body)
    )
      throw hierarchyError('error.savedPasswordUnavailable', 404);
    const password = store.getPassword(user.id);
    // Skip Express's automatic ETag. All API routes already use no-store.
    res.type('json').end(JSON.stringify({ password }));
  });
  app.put('/api/databases/:id/users/:userId', (req, res) => {
    const previous = store.get(req.params.userId);
    if (!previous) throw hierarchyError('error.connectionMissing', 404);
    const family = store.relatedIds(previous.id);
    const options = validateCredentialOptions(req.body);
    const profile = store.saveUser(
      req.params.id,
      req.body,
      req.params.userId,
      options,
    );
    const userChanged =
      options.password !== undefined ||
      ['name', 'username', 'readOnly', 'autoCommit', 'hasSavedPassword'].some(
        (key) => previous[key] !== profile[key],
      );
    const affectedIds = userChanged
      ? family
      : (req.body.proxyChanges?.remove.map((item) => item.id) ?? []);
    for (const id of affectedIds) sessions.closeProfile(id);
    res.json({ profile, affectedIds });
  });
  app.post('/api/connections/:id/proxies', (req, res) =>
    res.status(201).json({
      profiles: store.addProxies(req.params.id, req.body),
      affectedIds: [],
    }),
  );
  app.put('/api/connections/:id/proxies/:proxyId', (req, res) => {
    const { id, proxyId } = req.params;
    const previous = store.get(proxyId);
    const profile = store.saveProxy(id, req.body, proxyId);
    const changed = previous.proxySchema !== profile.proxySchema;
    if (changed) sessions.closeProfile(proxyId);
    res.json({ profile, affectedIds: changed ? [proxyId] : [] });
  });
}
