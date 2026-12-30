export function activityMatches(entry, { search = '', source = 'all' }) {
  if (source !== 'all' && entry.source !== source) return false;
  const term = search.trim().toLowerCase();
  if (!term) return true;
  const text = `${entry.sql}\n${JSON.stringify(entry.binds ?? [])}`;
  return text.toLowerCase().includes(term);
}

function page(entries, { before = Infinity, limit = 100 } = {}) {
  const eligible = entries.filter((entry) => entry.sequence < before);
  const result = eligible.slice(0, limit);
  return {
    entries: result,
    matchingCount: entries.length,
    nextBefore: eligible.length > limit ? result.at(-1).sequence : null,
  };
}

export function createActivityGroups(entries) {
  const groups = new Map(),
    bySql = new Map(),
    byEntry = new Map();

  function summary(group) {
    const latest = [...group.running.values()].at(-1) ?? group.latest;
    return {
      id: group.id,
      sql: group.sql,
      sequence: group.sequence,
      revision: group.revision,
      runCount: group.ids.length,
      sources: [...group.sources],
      startedAt: latest.startedAt,
      state: latest.state,
      duration: latest.duration,
      rowCount: latest.rowCount,
      moreRows: latest.moreRows,
    };
  }

  return {
    get count() {
      return groups.size;
    },
    update(entry) {
      let group = bySql.get(entry.sql);
      if (!group) {
        group = {
          id: entry.id,
          sql: entry.sql,
          sequence: groups.size + 1,
          ids: [],
          sources: new Set(),
          running: new Map(),
        };
        groups.set(group.id, group);
        bySql.set(entry.sql, group);
      }
      if (!byEntry.has(entry.id)) {
        group.ids.push(entry.id);
        byEntry.set(entry.id, group);
      }
      group.sources.add(entry.source ?? 'internal');
      group.revision = entry.revision;
      if (!group.latest || entry.sequence >= group.latest.sequence) {
        group.latest = entry;
      }
      if (entry.state === 'running') group.running.set(entry.id, entry);
      else group.running.delete(entry.id);
    },
    forEntry(id) {
      const group = byEntry.get(id);
      return group ? summary(group) : null;
    },
    list(options = {}) {
      const matching = [...groups.values()]
        .reverse()
        .filter((group) =>
          group.ids.some((id) => activityMatches(entries.get(id), options)),
        );
      return {
        ...page(matching.map(summary), options),
        count: groups.size,
      };
    },
    runs(id, options = {}) {
      const group = groups.get(id);
      if (!group) return null;
      const matching = group.ids
        .slice()
        .reverse()
        .map((key) => entries.get(key))
        .filter((entry) => activityMatches(entry, options));
      return {
        ...page(matching, options),
        count: group.ids.length,
        lastSequence: group.latest.sequence,
      };
    },
  };
}
