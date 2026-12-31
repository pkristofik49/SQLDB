import { translate } from '../shared/i18n.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { prepareStore } from './store-schema.js';
import { createCredentialVault, sameCredentialTarget } from './credentials.js';
import { validTnsAlias } from '../shared/oracle-settings.js';
import { createDatabaseGroups } from './database-groups.js';
import { createDatabaseCategories } from './database-categories.js';
import { createProjects } from './projects.js';
import { createSettings } from './settings.js';
import { worksheetFiles } from './worksheet-files.js';
import { createThemes } from './themes.js';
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
  const vault = createCredentialVault(directory);
  let hierarchy;
  try {
    prepareStore(db, directory, vault);
    hierarchy = createConnectionHierarchy(db);
  } catch (error) {
    db.close();
    throw error;
  }
  const { connectionKey, writeConnection } = hierarchy;
  const groups = createDatabaseGroups(db, hierarchy);
  const categories = createDatabaseCategories(db);
  const defaultFolder = resolve(directory, 'worksheets');
  const settings = createSettings(db, defaultFolder, categories.list);
  const get = (id) => hierarchy.resolve(hierarchy.raw(id));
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
    worksheets: worksheetFiles(db, defaultFolder, settings.getSettings),
    ...groups,
    saveCategory: categories.saveCategory,
    removeCategory: categories.removeCategory,
    ...createProjects(db, connectionKey),
    ...settings,
    ...createThemes(db),
    palettes: createThemes(db, true),
    list: () => hierarchy.allUsers().map(hierarchy.resolve),
    get,
    legacyIds: () => db.prepare('SELECT * FROM legacy_ids').all(),
    getPassword(id) {
      const key = connectionKey(get(id)?.credentialId ?? id);
      const row = db
        .prepare('SELECT encrypted FROM credentials WHERE connection_id=?')
        .get(key);
      return row ? vault.decrypt(String(key), row.encrypted) : undefined;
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
      // Secret fields never belong to the public connection JSON.
      const {
        password: ignoredPassword,
        savePassword: ignoredOption,
        hasSavedPassword: ignoredFlag,
        ...safeProfile
      } = profile;
      // A new SQLite file and its first access share the parent transaction.
      db.exec('SAVEPOINT save_connection');
      let attached;
      try {
        attached = writeConnection(hierarchy.attach(safeProfile));
        const key = connectionKey(attached.id);
        for (const id of hierarchy.relatedIds(attached.id)) {
          const child = hierarchy.raw(id);
          if (child.parentUserId)
            writeConnection({ ...child, databaseId: attached.databaseId });
        }
        if (
          attached.type !== 'sqlite' &&
          savePassword &&
          password !== undefined
        ) {
          const encrypted = vault.encrypt(
            String(key),
            password,
            !db.prepare('SELECT 1 FROM credentials LIMIT 1').get(),
          );
          db.prepare(
            'INSERT INTO credentials VALUES (?, ?) ON ' +
              'CONFLICT(connection_id) DO UPDATE SET ' +
              'encrypted=excluded.encrypted',
          ).run(key, encrypted);
        } else if (remove)
          db.prepare('DELETE FROM credentials WHERE connection_id=?').run(key);
        if (proxyChanges !== undefined)
          applyProxyChanges(attached, proxyChanges);
        db.exec('RELEASE save_connection');
      } catch (error) {
        db.exec('ROLLBACK TO save_connection; RELEASE save_connection');
        throw error;
      }
      return get(attached.id);
    },
    remove(id) {
      db.exec('SAVEPOINT remove_connection');
      try {
        for (const child of hierarchy.relatedIds(id))
          db.prepare('DELETE FROM connections WHERE id=?').run(
            connectionKey(child),
          );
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
    saveDatabase(input, id) {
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
      let database = {
        id,
        name: profile.name,
        ...endpoint(profile),
        color: profile.color,
        categoryId: categories.validateCategoryId(
          input.categoryId === undefined
            ? previous?.categoryId
            : input.categoryId,
        ),
        groupId: groups.validateGroupId(
          input.groupId === undefined ? previous?.groupId : input.groupId,
        ),
      };
      const metadataOnly =
        previous &&
        previous.name === database.name &&
        previous.color === database.color &&
        JSON.stringify(endpoint(previous)) ===
          JSON.stringify(endpoint(database));
      const affectedIds = metadataOnly ? [] : ids;
      let undoFile;
      db.exec('BEGIN');
      try {
        database = hierarchy.writeDatabase(database);
        if (createFile) {
          store.saveUser(database.id, {
            name: 'SQLite',
            readOnly: profile.readOnly,
            autoCommit: profile.autoCommit,
          });
          undoFile = createSqliteFile(profile.filename);
        }
        if (previous && !sameCredentialTarget(previous, database))
          for (const child of affectedIds)
            db.prepare('DELETE FROM credentials WHERE connection_id=?').run(
              connectionKey(child),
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
    saveUser(databaseId, input, id, options = {}) {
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
      const item = { createdAt: new Date().toISOString(), ...entry };
      const added = db
        .prepare('INSERT INTO history VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          connectionKey(get(item.connectionId)?.id),
          item.connectionName,
          item.sql,
          item.status,
          item.duration,
          item.rowCount ?? null,
          item.error ?? null,
          item.createdAt,
        );
      item.id = String(added.lastInsertRowid);
      db.prepare(
        'DELETE FROM history WHERE id NOT IN (SELECT id FROM history ' +
          'ORDER BY rowid DESC LIMIT 500)',
      ).run();
      return item;
    },
    history: () =>
      db
        .prepare(
          `
      SELECT CAST(h.id AS TEXT) id,
        coalesce(c.alias, CAST(h.connection_id AS TEXT)) connectionId,
        h.connection_name connectionName, h.sql, h.status, h.duration,
        h.row_count rowCount, h.error, h.created_at createdAt
      FROM history h LEFT JOIN connections c ON c.id=h.connection_id
      ORDER BY h.id DESC LIMIT 500
    `,
        )
        .all(),
    clearHistory: () => db.prepare('DELETE FROM history').run(),
    close: () => db.close(),
  };
  return store;
}

export function validateProfile(input, id) {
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
