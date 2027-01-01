import { randomUUID } from 'node:crypto';
import { createActivityGroups } from './activity-groups.js';

export function createQueryObserver(publish = () => {}) {
  const send = (activity) => {
    try {
      publish(activity);
    } catch {
      /* Monitoring must not interrupt SQL. */
    }
  };
  return {
    async run(
      sql,
      binds,
      execute,
      { source = 'internal', phase = 'execute' } = {},
    ) {
      let parameters = [];
      try {
        parameters = JSON.parse(
          JSON.stringify(binds ?? [], (key, value) =>
            typeof value === 'bigint' ? value.toString() : value,
          ),
        );
      } catch {}
      const query = {
        id: randomUUID(),
        sql,
        binds: parameters,
        source,
        phase,
        startedAt: Date.now(),
        state: 'running',
      };
      send(query);
      try {
        const result = await execute();
        const counts = {};
        if (phase === 'execute' && Number.isSafeInteger(result?.rowCount)) {
          counts.rowCount = result.rowCount;
          // PostgreSQL can supply the full count even for a limited preview.
          if (result.truncated && result.rowCount === result.rows?.length)
            counts.moreRows = true;
        }
        send({
          ...query,
          ...counts,
          state: 'success',
          endedAt: Date.now(),
          duration: Date.now() - query.startedAt,
        });
        return result;
      } catch (error) {
        send({
          ...query,
          state:
            error.errorNum === 1013 || error.code === '57014'
              ? 'cancelled'
              : 'error',
          endedAt: Date.now(),
          duration: Date.now() - query.startedAt,
          error: error.message,
        });
        throw error;
      }
    },
  };
}

export function createActivityState() {
  const running = new Map(),
    entries = new Map(),
    listeners = new Set();
  const groups = createActivityGroups(entries);
  let last = null,
    closed = false,
    revision = 0;
  const current = () => [...running.values()].at(-1) ?? null;
  const snapshot = () => ({
    current: current(),
    last,
    closed,
    count: entries.size,
    groupCount: groups.count,
    revision,
  });
  function notify(entry) {
    const changed = entry ? { entry, group: groups.forEntry(entry.id) } : {};
    const state = { ...snapshot(), ...changed };
    for (const listener of listeners) {
      try {
        listener(state);
      } catch {
        listeners.delete(listener);
      }
    }
  }
  function remember(query) {
    const previous = entries.get(query.id);
    const entry = {
      ...previous,
      ...query,
      sequence: previous?.sequence ?? entries.size + 1,
      revision: ++revision,
    };
    entries.set(entry.id, entry);
    groups.update(entry);
    return entry;
  }
  return {
    snapshot,
    groups(options = {}) {
      const page = groups.list(options);
      // Repeated SQL keeps its original group position for stable pagination.
      // Include the status bar's group if it falls beyond the first page.
      if (
        page.nextBefore &&
        (options.before ?? Infinity) === Infinity &&
        !options.search &&
        (options.source ?? 'all') === 'all'
      ) {
        const group = groups.forEntry((current() ?? last).id);
        if (group.sequence < page.nextBefore) page.focusGroup = group;
      }
      return {
        ...page,
        runCount: entries.size,
        closed,
        revision,
      };
    },
    runs(id, options) {
      const result = groups.runs(id, options);
      return result ? { ...result, closed, revision } : null;
    },
    update(query) {
      if (closed) return;
      const entry = remember(query);
      if (entry.state === 'running') running.set(entry.id, entry);
      else {
        running.delete(entry.id);
        // Keep the meaningful statement after ROLLBACK or a setup command.
        if (entry.phase === 'execute' || !last || last.phase !== 'execute')
          last = entry;
      }
      notify(entry);
    },
    history({
      before = Infinity,
      limit = 100,
      search = '',
      source = 'all',
    } = {}) {
      const term = search.trim().toLowerCase();
      const matching = [...entries.values()]
        .reverse()
        .filter(
          (entry) =>
            (source === 'all' || entry.source === source) &&
            (!term ||
              `${entry.sql}\n${JSON.stringify(entry.binds ?? [])}`
                .toLowerCase()
                .includes(term)),
        );
      const eligible = matching.filter((entry) => entry.sequence < before),
        page = eligible.slice(0, limit);
      return {
        entries: page,
        count: entries.size,
        matchingCount: matching.length,
        closed,
        revision,
        nextBefore: eligible.length > limit ? page.at(-1).sequence : null,
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
    close() {
      if (closed) return;
      for (const query of running.values()) {
        const entry = remember({
          ...query,
          state: 'cancelled',
          endedAt: Date.now(),
          duration: Date.now() - query.startedAt,
        });
        if (entry.phase === 'execute' || !last || last.phase !== 'execute') {
          last = entry;
        }
        running.delete(entry.id);
        notify(entry);
      }
      running.clear();
      closed = true;
      notify();
      listeners.clear();
    },
  };
}
