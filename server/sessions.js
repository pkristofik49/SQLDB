import { limits } from '../shared/runtime-limits.js';
import { translate } from '../shared/i18n.js';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createActivityState } from './query-activity.js';
import { hiddenTypes, queryDefaults } from '../shared/explorer-options.js';
import { testTimeout } from './oracle/utplsql.js';
import { outputOptions } from '../shared/oracle/dbms-output.js';
import { sameCredentialTarget } from './credentials.js';

export function createSessions({
  timeout,
  getSettings = () => queryDefaults,
} = {}) {
  const sessions = new Map();
  const archives = new Map();
  const children = new Set();
  const idleTimer = setInterval(() => {
    for (const [id, session] of sessions)
      if (
        session.pending.size === 0 &&
        Date.now() - session.lastUsed > limits.idleMinutes * 60000
      )
        close(id);
    for (const [id, archive] of archives)
      if (Date.now() - archive.closedAt > limits.archiveMinutes * 60000)
        archives.delete(id);
  }, 60000);
  idleTimer.unref();

  function close(id) {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    archives.set(id, { activity: session.activity, closedAt: Date.now() });
    session.activity.close();
    for (const pending of session.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(translate('cs', 'error.sessionClosed')));
    }
    session.pending.clear();
    session.worker.kill();
    return session.closed;
  }
  function wait(session, id, duration, perStatement = false, cancel = false) {
    return new Promise((resolve, reject) => {
      const timer =
        duration &&
        setTimeout(() => {
          session.pending.delete(id);
          const key = cancel ? 'editor.cancelMissed' : 'error.timeout';
          reject(new Error(translate('cs', key)));
          if (!cancel) close(session.id);
        }, duration);
      session.pending.set(id, { resolve, reject, timer, perStatement });
    });
  }
  return {
    matchingEngines(types) {
      return [...sessions.values()]
        .filter(({ profile }) => types.includes(profile.type))
        .map(({ id, profile }) => ({ id, type: profile.type }));
    },
    async open(profile, password, newPassword) {
      if (getSettings().disabledEngines?.includes(profile.type))
        throw new Error(translate('cs', 'error.engineDisabled'));
      if (sessions.size >= limits.sessions)
        throw new Error(translate('cs', 'error.connectionLimit'));
      const id = randomUUID();
      // A child process can be killed while SQLite is inside a native call.
      const worker = fork(new URL('./worker.js', import.meta.url), [], {
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        serialization: 'advanced',
        windowsHide: true,
      });
      const session = {
        id,
        worker,
        profile,
        pending: new Map(),
        lastUsed: Date.now(),
        busy: false,
        activity: createActivityState(),
      };
      session.closed = new Promise((resolve) => worker.once('close', resolve));
      children.add(session.closed);
      session.closed.then(() => children.delete(session.closed));
      worker.stderr.resume();
      sessions.set(id, session);
      worker.on(
        'message',
        ({
          id: messageId,
          result,
          error,
          type,
          activity,
          dbmsOutput,
          transactionActive,
        }) => {
          if (type === 'activity') {
            // Catalog pages are separate statements in one worker call.
            if (activity.state === 'running' && activity.phase === 'execute') {
              for (const call of session.pending.values())
                if (call.perStatement && call.timer) call.timer.refresh();
            }
            session.activity.update(activity);
            return;
          }
          const pending = session.pending.get(messageId);
          if (!pending) return;
          session.pending.delete(messageId);
          clearTimeout(pending.timer);
          if (error)
            pending.reject(
              Object.assign(new Error(error), {
                transactionActive,
                dbmsOutput,
              }),
            );
          else pending.resolve(result);
        },
      );
      worker.on('error', () => close(id));
      worker.on('exit', () => close(id));
      const ready = wait(session, 'ready', limits.loginMs);
      worker.send({ profile, password, newPassword });
      try {
        session.passwordWarning = (await ready).passwordWarning;
      } catch (error) {
        close(id);
        throw error;
      }
      return id;
    },
    get: (id) => sessions.get(id),
    hasDatabase(id) {
      return [...sessions.values()].some((s) => s.profile.databaseId === id);
    },
    refreshDatabase(id, profiles) {
      for (const session of sessions.values()) {
        if (session.profile.databaseId !== id) continue;
        const updated = profiles.find((p) => p.id === session.profile.id);
        if (updated) session.profile = updated;
      }
    },
    updatePassword(user, password) {
      for (const { profile, worker } of sessions.values()) {
        if (profile.credentialId !== user.id || !worker.connected) continue;
        const { parentUserId, proxySchema } = profile;
        if (
          sameCredentialTarget(profile, { ...user, parentUserId, proxySchema })
        )
          worker.send({ updatePassword: password }, () => {});
      }
    },
    getActivity: (id) =>
      sessions.get(id)?.activity ?? archives.get(id)?.activity,
    async call(id, method, ...args) {
      const session = sessions.get(id);
      if (!session) {
        const error = new Error(translate('cs', 'error.expired'));
        error.status = 410;
        throw error;
      }
      // Worksheet cleanup can wait in the worker queue behind another tab.
      if (method === 'cancelQuery') {
        const key = randomUUID();
        const reply = wait(session, key, limits.loginMs, false, true);
        session.worker.send({ id: key, method, args });
        return reply;
      }
      const cleanup = method === 'releaseWorksheet';
      if (session.busy && !cleanup) {
        const error = new Error(translate('cs', 'error.busy'));
        error.status = 409;
        throw error;
      }
      const settings = getSettings();
      if (!cleanup) session.busy = true;
      session.lastUsed = Date.now();
      const messageId = randomUUID();
      const user = method === 'execute' || method === 'exportRows';
      const seconds = user ? settings.userTimeout : settings.systemTimeout;
      const special =
        cleanup ||
        method === 'objectAction' ||
        (method === 'utplsql' && args[0]?.action === 'run');
      const duration = special
        ? testTimeout + 30000
        : (timeout ?? seconds * 1000);
      if (method === 'objects') {
        const hidden = hiddenTypes(
          settings.explorerTypes,
          settings.separatePackages,
        );
        args = [args[0], args[1], [...hidden]];
      }
      const result = wait(session, messageId, duration, !special && !user);
      session.worker.send({
        id: messageId,
        method,
        args,
        options: {
          duration,
          batchSize: settings.systemBatchSize,
          ...outputOptions(settings),
        },
      });
      try {
        return await result;
      } finally {
        if (!cleanup) session.busy = false;
        session.lastUsed = Date.now();
      }
    },
    close,
    closeProfile(profileId) {
      for (const [id, session] of sessions)
        if (session.profile.id === profileId) close(id);
    },
    async shutdown() {
      clearInterval(idleTimer);
      for (const id of sessions.keys()) close(id);
      await Promise.all([...children]);
      archives.clear();
    },
  };
}
