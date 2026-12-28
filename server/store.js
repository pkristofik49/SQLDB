import { translate } from '../shared/i18n.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createCredentialVault, sameCredentialTarget } from './credentials.js';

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
  const publicProfile = (row) =>
    row
      ? { ...JSON.parse(row.profile), hasSavedPassword: !!row.has_password }
      : null;
  const selectProfiles =
    'SELECT c.profile, EXISTS(SELECT 1 FROM credentials p WHERE ' +
    'p.connection_id=c.id) AS has_password FROM connections c';
  const get = (id) =>
    publicProfile(db.prepare(`${selectProfiles} WHERE c.id=?`).get(id));
  return {
    list: () =>
      db.prepare(`${selectProfiles} ORDER BY c.rowid`).all().map(publicProfile),
    get,
    getPassword(id) {
      const row = db
        .prepare('SELECT encrypted FROM credentials WHERE connection_id=?')
        .get(id);
      return row ? vault.decrypt(id, row.encrypted) : undefined;
    },
    save(profile, { savePassword, password } = {}) {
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
      db.exec('BEGIN');
      try {
        db.prepare(
          'INSERT INTO connections VALUES (?, ?) ON CONFLICT(id) DO ' +
            'UPDATE SET profile=excluded.profile',
        ).run(profile.id, JSON.stringify(safeProfile));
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
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return get(profile.id);
    },
    remove: (id) => db.prepare('DELETE FROM connections WHERE id = ?').run(id),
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
        item.rowCount ?? 0,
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
    color: ['green', 'blue', 'orange', 'purple'].includes(input.color)
      ? input.color
      : 'green',
  };
  if (input.type === 'sqlite') {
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
    }
    if (!profile.host || !profile.database || !profile.username)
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
