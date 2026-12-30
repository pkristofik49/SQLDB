import { randomUUID } from 'node:crypto';
import { translate } from '../shared/i18n.js';

const endpointKeys = [
  'type',
  'host',
  'port',
  'database',
  'filename',
  'ssl',
  'oracleMode',
  'oracleClientLibDir',
  'oracleConnectionType',
  'oracleTnsAlias',
  'oracleConfigDir',
];
export const endpoint = (profile) => ({
  ...(profile.type === 'oracle'
    ? {
        oracleMode: 'thin',
        oracleClientLibDir: '',
        oracleConnectionType: 'basic',
        oracleTnsAlias: '',
        oracleConfigDir: '',
      }
    : {}),
  ...Object.fromEntries(
    endpointKeys
      .filter((key) => profile[key] !== undefined)
      .map((key) => [key, profile[key]]),
  ),
});
const target = (profile) => {
  const values = endpoint(profile);
  return JSON.stringify(endpointKeys.map((key) => values[key] ?? ''));
};
export function hierarchyError(key, status = 400) {
  return Object.assign(new Error(translate('cs', key)), { status });
}
export function createConnectionHierarchy(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS databases ' +
      '(id TEXT PRIMARY KEY, profile TEXT NOT NULL)',
  );
  const raw = (id) => {
    if (typeof id !== 'string') return null;
    const row = db
      .prepare('SELECT profile FROM connections WHERE id=?')
      .get(id);
    return row ? JSON.parse(row.profile) : null;
  };
  const database = (id) => {
    if (typeof id !== 'string') return null;
    const row = db.prepare('SELECT profile FROM databases WHERE id=?').get(id);
    return row ? JSON.parse(row.profile) : null;
  };
  const databases = () =>
    db
      .prepare('SELECT profile FROM databases ORDER BY ' + 'rowid')
      .all()
      .map((row) => JSON.parse(row.profile));
  function writeDatabase(profile) {
    db.prepare(
      'INSERT INTO databases VALUES (?,?) ON CONFLICT(id) DO ' +
        'UPDATE SET profile=excluded.profile',
    ).run(profile.id, JSON.stringify(profile));
    return profile;
  }
  function attach(profile) {
    let parent = database(profile.databaseId);
    if (!parent || target(parent) !== target(profile))
      parent = databases().find((item) => target(item) === target(profile));
    parent ??= writeDatabase({
      id: randomUUID(),
      name: profile.name,
      ...endpoint(profile),
      color: profile.color || 'green',
    });
    return { ...profile, databaseId: parent.id };
  }
  // Migration adds only grouping metadata; connection IDs and encrypted
  // credentials keep their original identity and remain usable.
  db.exec('BEGIN');
  try {
    for (const row of db.prepare('SELECT id,profile FROM connections').all()) {
      const profile = JSON.parse(row.profile);
      if (profile.databaseId && database(profile.databaseId)) continue;
      db.prepare('UPDATE connections SET profile=? WHERE id=?').run(
        JSON.stringify(attach(profile)),
        row.id,
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  function resolve(profile) {
    if (!profile) return null;
    const user = profile.parentUserId ? raw(profile.parentUserId) : profile;
    if (!user || user.parentUserId) return null;
    const parent = database(user.databaseId);
    if (!parent) return null;
    const hasPassword = !!db
      .prepare('SELECT 1 FROM credentials WHERE connection_id=?')
      .get(user.id);
    return {
      ...profile,
      ...endpoint(parent),
      databaseId: parent.id,
      databaseName: parent.name,
      username: user.username,
      readOnly: user.readOnly,
      // Older writable accounts committed each statement automatically.
      autoCommit: user.autoCommit ?? !user.readOnly,
      credentialId: user.id,
      name: profile.parentUserId
        ? `${parent.name} · ${user.username}[${profile.proxySchema}]`
        : profile.hierarchical
          ? `${parent.name} · ${profile.userLabel}`
          : profile.name,
      hasSavedPassword: hasPassword,
    };
  }
  const relatedIds = (id) =>
    db
      .prepare('SELECT profile FROM connections')
      .all()
      .map((row) => JSON.parse(row.profile))
      .filter((item) => item.id === id || item.parentUserId === id)
      .map((item) => item.id);
  return {
    raw,
    database,
    databases,
    attach,
    resolve,
    relatedIds,
    writeDatabase,
    databaseIds(id) {
      return db
        .prepare('SELECT profile FROM connections')
        .all()
        .map((row) => JSON.parse(row.profile))
        .filter(
          (item) =>
            (item.parentUserId
              ? raw(item.parentUserId)?.databaseId
              : item.databaseId) === id,
        )
        .map((item) => item.id);
    },
    removeDatabase(id) {
      db.prepare('DELETE FROM databases WHERE id=?').run(id);
    },
    writeProxy(user, schema, id) {
      if (id !== undefined && raw(id)?.parentUserId !== user.id)
        throw hierarchyError('error.connectionMissing', 404);
      const existing = db
        .prepare('SELECT profile FROM connections')
        .all()
        .map((row) => JSON.parse(row.profile))
        .find(
          (item) =>
            item.id !== id &&
            item.parentUserId === user.id &&
            item.proxySchema === schema,
        );
      if (existing) throw hierarchyError('hierarchy.duplicateProxy');
      const profile = {
        id: id ?? randomUUID(),
        databaseId: user.databaseId,
        parentUserId: user.id,
        proxySchema: schema,
      };
      if (id === undefined)
        db.prepare('INSERT INTO connections VALUES (?,?)').run(
          profile.id,
          JSON.stringify(profile),
        );
      else
        db.prepare('UPDATE connections SET profile=? WHERE id=?').run(
          JSON.stringify(profile),
          id,
        );
      return resolve(profile);
    },
  };
}
