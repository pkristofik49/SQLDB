import {
  createProfileIds,
  deserializeProfile,
  serializeProfile,
} from './profile-ids.js';
import { translate } from '../shared/i18n.js';
import {
  cloneDatabaseName,
  databaseNameTaken,
} from '../shared/database-names.js';

import { endpointFields } from '../shared/database-engines.js';
export const endpoint = (profile) => ({
  type: profile.type,
  ...endpointFields(profile),
});
const target = (profile) => JSON.stringify(endpoint(profile));
export function hierarchyError(key, status = 400) {
  return Object.assign(new Error(translate('cs', key)), { status });
}
export function createConnectionHierarchy(db) {
  const { connectionKey, writeConnection } = createProfileIds(db);
  const allUsers = () =>
    db
      .prepare('SELECT * FROM connections ORDER BY id')
      .all()
      .map(deserializeProfile);
  const raw = (id) => {
    const row = db
      .prepare('SELECT * FROM connections WHERE id=?')
      .get(connectionKey(id));
    return deserializeProfile(row);
  };
  const database = (id) => {
    if (typeof id !== 'string' || !/^[1-9]\d*$/.test(id)) return null;
    const row = db.prepare('SELECT * FROM databases WHERE id=?').get(id);
    return deserializeProfile(row);
  };
  const databases = () =>
    db
      .prepare('SELECT * FROM databases ORDER BY id')
      .all()
      .map(deserializeProfile);
  function writeDatabase(profile) {
    const previous = database(profile.id);
    if (
      previous?.name !== profile.name &&
      databaseNameTaken(databases(), profile.name, previous)
    )
      throw hierarchyError('error.databaseNameTaken', 409);
    const row = db
      .prepare(
        'INSERT INTO databases VALUES (?,?) ON CONFLICT(id) DO ' +
          'UPDATE SET profile=excluded.profile RETURNING id',
      )
      .get(profile.id ?? null, serializeProfile(profile));
    return { ...profile, id: String(row.id) };
  }
  function attach(profile) {
    let parent = database(profile.databaseId);
    if (!parent || target(parent) !== target(profile))
      parent = databases().find((item) => target(item) === target(profile));
    if (!parent) {
      // Legacy accounts supply an account label, not a database name.
      const catalog = databases();
      const name = databaseNameTaken(catalog, profile.name)
        ? cloneDatabaseName(catalog, profile.name)
        : profile.name;
      parent = writeDatabase({
        name,
        ...endpoint(profile),
        color: profile.color || 'green',
      });
    }
    return { ...profile, databaseId: parent.id };
  }
  // Profiles predating the hierarchy have no databaseId yet.
  db.exec('BEGIN');
  try {
    for (const profile of allUsers()) {
      if (profile.databaseId && database(profile.databaseId)) continue;
      writeConnection(attach(profile));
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
      .get(connectionKey(user.id));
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
    allUsers()
      .filter((item) => item.id === id || item.parentUserId === id)
      .map((item) => item.id);
  return {
    allUsers,
    connectionKey,
    writeConnection,
    raw,
    database,
    databases,
    attach,
    resolve,
    relatedIds,
    writeDatabase,
    databaseIds(id) {
      return allUsers()
        .filter(
          (item) =>
            (item.parentUserId
              ? raw(item.parentUserId)?.databaseId
              : item.databaseId) === id,
        )
        .map((item) => item.id);
    },
    removeDatabase(id) {
      if (!database(id)) throw hierarchyError('error.connectionMissing', 404);
      db.prepare('DELETE FROM databases WHERE id=?').run(id);
    },
    writeProxy(user, schema, id) {
      if (id !== undefined && raw(id)?.parentUserId !== user.id)
        throw hierarchyError('error.connectionMissing', 404);
      const existing = allUsers().find(
        (item) =>
          item.id !== id &&
          item.parentUserId === user.id &&
          item.proxySchema === schema,
      );
      if (existing) throw hierarchyError('hierarchy.duplicateProxy');
      const profile = {
        id,
        databaseId: user.databaseId,
        parentUserId: user.id,
        proxySchema: schema,
      };
      return resolve(writeConnection(profile));
    },
  };
}
