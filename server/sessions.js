import { translate } from '../shared/i18n.js';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createActivityState } from './query-activity.js';
import { testTimeout } from './utplsql.js';

export function createSessions({ timeout = 30000 } = {}) {
  const sessions = new Map();
  const archives = new Map();
  const children = new Set();
  const idleTimer = setInterval(() => {
    for (const [id, session] of sessions)
      if (
        session.pending.size === 0 &&
        Date.now() - session.lastUsed > 30 * 60 * 1000
      )
        close(id);
    for (const [id, archive] of archives)
      if (Date.now() - archive.closedAt > 30 * 60 * 1000) archives.delete(id);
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
  function wait(session, id, duration) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        session.pending.delete(id);
        reject(new Error(translate('cs', 'error.timeout')));
        close(session.id);
      }, duration);
      session.pending.set(id, { resolve, reject, timer });
    });
  }
  return {
    async open(profile, password) {
      if (sessions.size >= 12)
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
      const ready = wait(session, 'ready', 20000);
      worker.send({ profile, password });
      try {
        await ready;
      } catch (error) {
        close(id);
        throw error;
      }
      return id;
    },
    get: (id) => sessions.get(id),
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
      const cleanup = method === 'releaseWorksheet';
      if (session.busy && !cleanup) {
        const error = new Error(translate('cs', 'error.busy'));
        error.status = 409;
        throw error;
      }
      if (!cleanup) session.busy = true;
      session.lastUsed = Date.now();
      const messageId = randomUUID();
      const duration =
        cleanup ||
        method === 'objectAction' ||
        (method === 'utplsql' && args[0]?.action === 'run')
          ? testTimeout + 30000
          : timeout;
      const result = wait(session, messageId, duration);
      session.worker.send({ id: messageId, method, args });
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
