import { translate } from '../shared/i18n.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createCredentialVault, sameCredentialTarget } from './credentials.js';
import { validTnsAlias } from '../shared/oracle-settings.js';
import { createDatabaseGroups } from './database-groups.js';
import { createProjects } from './projects.js';
import { createSettings } from './settings.js';
import { createSqliteFile } from './sqlite-file.js';
import {
  createConnectionHierarchy,
  endpoint,
  hierarchyError,
} from './connection-hierarchy.js';

export const dataDir = resolve(process.env.SQLDB_DATA_DIR || 'data');

export function createStore(directory = dataDir) {
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(resolve(directory, 'sqldb.sqlite'));
  db.exec(
    [
      'PRAGMA journal_mode=WAL;',
      '    PRAGMA foreign_keys=ON;',
      '    CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY ' +
        'KEY, profile TEXT NOT NULL);',
      '    CREATE TABLE IF NOT EXISTS credentials (connection_id ' +
        'TEXT PRIMARY KEY REFERENCES connections(id) ON DELETE ' +
        'CASCADE, encrypted TEXT NOT NULL);',
      '    CREATE TABLE IF NOT EXISTS history (',
      '      id TEXT PRIMARY KEY, connection_id TEXT, ' +
        'connection_name TEXT, sql TEXT,',
      '      status TEXT, duration REAL, row_count INTEGER, error ' +
        'TEXT, created_at TEXT',
      '    );',
    ].join('\n'),
  );
  const vault = createCredentialVault(directory);
  const hierarchy = createConnectionHierarchy(db);
  const groups = createDatabaseGroups(db, hierarchy);
  const publicProfile = (row) =>
    row ? hierarchy.resolve(JSON.parse(row.profile)) : null;
  const selectProfiles = 'SELECT c.profile FROM connections c';
  const get = (id) =>
    publicProfile(db.prepare(`${selectProfiles} WHERE c.id=?`).get(id));
  function applyProxyChanges(user, changes) {
    if (user.type !== 'oracle') throw hierarchyError('hierarchy.oracleOnly');
    const { add, remove } = changes ?? {};
    if (!Array.isArray(add) || add.length > 200 || !Array.isArray(remove))
      throw hierarchyError('hierarchy.invalidSchema');
    for (const schema of add) store.addProxy(user.id, { schema });
    for (const item of remove) {
      const proxy = hierarchy.raw(item?.id);
      if (proxy?.parentUserId !== user.id || proxy.proxySchema !== item.schema)
        throw hierarchyError('error.proxyChanged', 409);
      db.prepare('DELETE FROM connections WHERE id=?').run(proxy.id);
    }
  }
  const store = {
    ...groups,
    ...createProjects(db),
    ...createSettings(db),
    list: () =>
      db.prepare(`${selectProfiles} ORDER BY c.rowid`).all().map(publicProfile),
    get,
    getPassword(id) {
      id = get(id)?.credentialId ?? id;
      const row = db
        .prepare('SELECT encrypted FROM credentials WHERE connection_id=?')
        .get(id);
      return row ? vault.decrypt(id, row.encrypted) : undefined;
    },
    save(profile, { savePassword, password } = {}, proxyChanges) {
      if (hierarchy.raw(profile.id)?.parentUserId)
        throw hierarchyError('hierarchy.editParent');
      const previous = get(profile.id),
        sameTarget = sameCredentialTarget(previous, profile);
      const remove =
        profile.type === 'sqlite' || savePassword === false || !sameTarget;
      if (
        profile.type !== 'sqlite' &&
        savePassword === true &&
        password === undefined &&
        (!previous?.hasSavedPassword || !sameTarget)
      ) {
        const error = new Error(translate('cs', 'error.passwordRequired'));
        error.status = 400;
        throw error;
      }
      const encrypted =
        profile.type !== 'sqlite' &&
        savePassword === true &&
        password !== undefined
          ? vault.encrypt(
              profile.id,
              password,
              !db.prepare('SELECT 1 FROM credentials LIMIT 1').get(),
            )
          : null;
      // Secret fields never belong to the public connection JSON.
      const {
        password: ignoredPassword,
        savePassword: ignoredOption,
        hasSavedPassword: ignoredFlag,
        ...safeProfile
      } = profile;
      // A new SQLite file and its first access share the parent transaction.
      db.exec('SAVEPOINT save_connection');
      try {
        const attached = hierarchy.attach(safeProfile);
        db.prepare(
          'INSERT INTO connections VALUES (?, ?) ON CONFLICT(id) DO ' +
            'UPDATE SET profile=excluded.profile',
        ).run(profile.id, JSON.stringify(attached));
        for (const id of hierarchy.relatedIds(profile.id)) {
          const child = hierarchy.raw(id);
          if (!child.parentUserId) continue;
          db.prepare('UPDATE connections SET profile=? WHERE id=?').run(
            JSON.stringify({ ...child, databaseId: attached.databaseId }),
            id,
          );
        }
        if (remove)
          db.prepare('DELETE FROM credentials WHERE connection_id=?').run(
            profile.id,
          );
        if (encrypted !== null)
          db.prepare(
            'INSERT INTO credentials VALUES (?, ?) ON ' +
              'CONFLICT(connection_id) DO UPDATE SET ' +
              'encrypted=excluded.encrypted',
          ).run(profile.id, encrypted);
        if (proxyChanges !== undefined)
          applyProxyChanges(attached, proxyChanges);
        db.exec('RELEASE save_connection');
      } catch (error) {
        db.exec('ROLLBACK TO save_connection; RELEASE save_connection');
        throw error;
      }
      return get(profile.id);
    },
    remove(id) {
      db.exec('SAVEPOINT remove_connection');
      try {
        for (const child of hierarchy.relatedIds(id))
          db.prepare('DELETE FROM connections WHERE id=?').run(child);
        db.exec('RELEASE remove_connection');
      } catch (error) {
        db.exec('ROLLBACK TO remove_connection; RELEASE remove_connection');
        throw error;
      }
    },
    relatedIds: hierarchy.relatedIds,
    saveCredentials(id, options) {
      const user = hierarchy.raw(get(id)?.credentialId);
      if (!user) throw hierarchyError('error.connectionMissing', 404);
      store.save({ ...user, ...endpoint(get(user.id)) }, options);
      return get(id);
    },
    listDatabases() {
      const profiles = store.list();
      return hierarchy.databases().map((database) => ({
        ...database,
        users: profiles
          .filter(
            (item) => item.databaseId === database.id && !item.parentUserId,
          )
          .map((user) => ({
            ...user,
            proxies: profiles.filter((item) => item.parentUserId === user.id),
          })),
      }));
    },
    saveDatabase(input, id = randomUUID()) {
      const profile = validateProfile(
        { ...input, username: '__database_validation__' },
        id,
      );
      const previous = hierarchy.database(id);
      const createFile = input.createFile === true;
      if (createFile && (previous || profile.type !== 'sqlite'))
        throw hierarchyError('error.sqliteNewOnly');
      const ids = hierarchy.databaseIds(id);
      if (previous && previous.type !== profile.type)
        throw hierarchyError('hierarchy.typeLocked');
      const database = {
        id,
        name: profile.name,
        ...endpoint(profile),
        color: profile.color,
        groupId: groups.validateGroupId(
          input.groupId === undefined ? previous?.groupId : input.groupId,
        ),
      };
      const onlyGroupChanged =
        previous &&
        previous.name === database.name &&
        previous.color === database.color &&
        JSON.stringify(endpoint(previous)) ===
          JSON.stringify(endpoint(database));
      const affectedIds = onlyGroupChanged ? [] : ids;
      let undoFile;
      db.exec('BEGIN');
      try {
        hierarchy.writeDatabase(database);
        if (createFile) {
          store.saveUser(id, {
            name: 'SQLite',
            readOnly: profile.readOnly,
            autoCommit: profile.autoCommit,
          });
          undoFile = createSqliteFile(profile.filename);
        }
        if (previous && !sameCredentialTarget(previous, database))
          for (const child of affectedIds)
            db.prepare('DELETE FROM credentials WHERE connection_id=?').run(
              child,
            );
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        undoFile?.();
        throw error;
      }
      return { database, affectedIds };
    },
    removeDatabase(id) {
      const affectedIds = hierarchy.databaseIds(id);
      db.exec('BEGIN');
      try {
        for (const child of affectedIds) store.remove(child);
        hierarchy.removeDatabase(id);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return affectedIds;
    },
    saveUser(databaseId, input, id = randomUUID(), options = {}) {
      const database = hierarchy.database(databaseId);
      if (!database) throw hierarchyError('error.connectionMissing', 404);
      const previous = hierarchy.raw(id);
      if (
        previous &&
        (previous.databaseId !== databaseId || previous.parentUserId)
      )
        throw hierarchyError('hierarchy.invalidUser');
      if (database.type === 'oracle' && /[\[\]\r\n\0]/.test(input.username))
        throw hierarchyError('hierarchy.invalidUser');
      const userLabel = String(input.name || input.username || database.name)
        .trim()
        .slice(0, 80);
      return store.save(
        {
          ...validateProfile(
            {
              ...database,
              autoCommit: previous ? get(id).autoCommit : false,
              ...input,
              ...endpoint(database),
              name: userLabel,
            },
            id,
          ),
          databaseId,
          hierarchical: previous ? !!previous.hierarchical : true,
          userLabel,
        },
        options,
        input.proxyChanges,
      );
    },
    addProxy(userId, input) {
      return store.saveProxy(userId, input);
    },
    saveProxy(userId, input, proxyId) {
      const user = get(userId);
      const schema =
        typeof input.schema === 'string' ? input.schema.trim() : '';
      if (!user || user.parentUserId || user.type !== 'oracle')
        throw hierarchyError('hierarchy.oracleOnly');
      if (!schema || schema.length > 128 || /[\[\]\r\n\0]/.test(schema))
        throw hierarchyError('hierarchy.invalidSchema');
      return hierarchy.writeProxy(user, schema, proxyId);
    },
    addProxies(userId, input) {
      const schemas = input.schemas ?? [input.schema];
      if (!Array.isArray(schemas) || !schemas.length || schemas.length > 200)
        throw hierarchyError('hierarchy.invalidSchema');
      db.exec('BEGIN');
      try {
        const profiles = schemas.map((schema) =>
          store.addProxy(userId, { schema }),
        );
        db.exec('COMMIT');
        return profiles;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    log(entry) {
      const item = {
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        ...entry,
      };
      db.prepare('INSERT INTO history VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        item.id,
        item.connectionId,
        item.connectionName,
        item.sql,
        item.status,
        item.duration,
        item.rowCount ?? null,
        item.error ?? null,
        item.createdAt,
      );
      db.prepare(
        'DELETE FROM history WHERE id NOT IN (SELECT id FROM history ' +
          'ORDER BY rowid DESC LIMIT 500)',
      ).run();
      return item;
    },
    history: () =>
      db
        .prepare(
          [
            'SELECT id, connection_id AS connectionId, connection_name AS ' +
              'connectionName,',
            '      sql, status, duration, row_count AS rowCount, error, ' +
              'created_at AS createdAt FROM history ORDER BY rowid DESC ' +
              'LIMIT 500',
          ].join('\n'),
        )
        .all(),
    clearHistory: () => db.prepare('DELETE FROM history').run(),
    close: () => db.close(),
  };
  return store;
}

export function validateProfile(input, id = randomUUID()) {
  const text = (value, max = 250) =>
    typeof value === 'string' ? value.trim().slice(0, max) : '';
  const name = text(input.name, 80);
  if (!name) throw new Error(translate('cs', 'error.connectionName'));
  if (!['sqlite', 'postgres', 'oracle'].includes(input.type))
    throw new Error(translate('cs', 'error.databaseType'));
  const profile = {
    id,
    name,
    type: input.type,
    readOnly: input.readOnly !== false,
    autoCommit: input.autoCommit === true,
    color: ['green', 'blue', 'orange', 'purple'].includes(input.color)
      ? input.color
      : 'green',
  };
  if (input.type === 'sqlite') {
    if (
      input.createFile === true &&
      (typeof input.filename !== 'string' ||
        !input.filename.trim() ||
        input.filename.trim().length > 2000)
    )
      throw hierarchyError('error.sqliteNewPath');
    profile.filename = text(input.filename, 2000);
    if (!profile.filename) throw new Error(translate('cs', 'error.sqlitePath'));
  } else {
    profile.host = text(input.host);
    profile.port = Number(
      input.port || (input.type === 'postgres' ? 5432 : 1521),
    );
    profile.database = text(input.database);
    profile.username = text(input.username);
    profile.ssl = input.ssl === true;
    if (input.type === 'oracle') {
      if (
        input.oracleMode !== undefined &&
        !['thin', 'thick'].includes(input.oracleMode)
      )
        throw new Error(translate('cs', 'error.oracleMode'));
      profile.oracleMode = input.oracleMode || 'thin';
      profile.oracleClientLibDir = text(input.oracleClientLibDir, 2000);
      if (
        input.oracleConnectionType !== undefined &&
        !['basic', 'tns'].includes(input.oracleConnectionType)
      )
        throw new Error(translate('cs', 'error.oracleConnectionType'));
      profile.oracleConnectionType = input.oracleConnectionType || 'basic';
      profile.oracleTnsAlias = '';
      profile.oracleConfigDir = '';
      if (profile.oracleConnectionType === 'tns') {
        const alias =
          typeof input.oracleTnsAlias === 'string'
            ? input.oracleTnsAlias.trim()
            : '';
        if (!validTnsAlias(alias))
          throw new Error(translate('cs', 'error.oracleTnsAlias'));
        if (
          input.oracleConfigDir !== undefined &&
          (typeof input.oracleConfigDir !== 'string' ||
            input.oracleConfigDir.length > 2000 ||
            input.oracleConfigDir.includes('\0'))
        )
          throw new Error(translate('cs', 'error.oracleConfigDir'));
        profile.oracleTnsAlias = alias;
        profile.oracleConfigDir = text(input.oracleConfigDir, 2000);
        profile.host = '';
        profile.database = '';
        profile.port = 1521;
        profile.ssl = false;
      }
    }
    if (
      ((!profile.host || !profile.database) &&
        profile.oracleConnectionType !== 'tns') ||
      !profile.username
    )
      throw new Error(translate('cs', 'error.connectionFields'));
    if (
      !Number.isInteger(profile.port) ||
      profile.port < 1 ||
      profile.port > 65535
    )
      throw new Error(translate('cs', 'error.port'));
  }
  return profile;
}
