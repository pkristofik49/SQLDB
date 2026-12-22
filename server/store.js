import { translate } from '../shared/i18n.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export const dataDir = resolve(process.env.SQLDB_DATA_DIR || 'data');

export function createStore(directory = dataDir) {
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(resolve(directory, 'sqldb.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, profile TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY, connection_id TEXT, connection_name TEXT, sql TEXT,
      status TEXT, duration REAL, row_count INTEGER, error TEXT, created_at TEXT
    );`);
  return {
    list: () => db.prepare('SELECT profile FROM connections ORDER BY rowid').all().map(row => JSON.parse(row.profile)),
    get: (id) => { const row = db.prepare('SELECT profile FROM connections WHERE id = ?').get(id); return row ? JSON.parse(row.profile) : null; },
    save(profile) {
      db.prepare('INSERT INTO connections VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET profile=excluded.profile')
        .run(profile.id, JSON.stringify(profile));
      return profile;
    },
    remove: (id) => db.prepare('DELETE FROM connections WHERE id = ?').run(id),
    log(entry) {
      const item = { id: randomUUID(), createdAt: new Date().toISOString(), ...entry };
      db.prepare('INSERT INTO history VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        item.id, item.connectionId, item.connectionName, item.sql, item.status,
        item.duration, item.rowCount ?? 0, item.error ?? null, item.createdAt);
      db.prepare('DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY rowid DESC LIMIT 500)').run();
      return item;
    },
    history: () => db.prepare(`SELECT id, connection_id AS connectionId, connection_name AS connectionName,
      sql, status, duration, row_count AS rowCount, error, created_at AS createdAt FROM history ORDER BY rowid DESC LIMIT 500`).all(),
    clearHistory: () => db.prepare('DELETE FROM history').run(),
    close: () => db.close(),
  };
}

export function validateProfile(input, id = randomUUID()) {
  const text = (value, max = 250) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  const name = text(input.name, 80);
  if (!name) throw new Error(translate('cs', 'error.connectionName'));
  if (!['sqlite', 'postgres', 'oracle'].includes(input.type)) throw new Error(translate('cs', 'error.databaseType'));
  const profile = { id, name, type: input.type, readOnly: input.readOnly !== false, color: ['green', 'blue', 'orange', 'purple'].includes(input.color) ? input.color : 'green' };
  if (input.type === 'sqlite') {
    profile.filename = text(input.filename, 2000);
    if (!profile.filename) throw new Error(translate('cs', 'error.sqlitePath'));
  } else {
    profile.host = text(input.host);
    profile.port = Number(input.port || (input.type === 'postgres' ? 5432 : 1521));
    profile.database = text(input.database);
    profile.username = text(input.username);
    profile.ssl = input.ssl === true;
    if (input.type === 'oracle') {
      if (input.oracleMode !== undefined && !['thin','thick'].includes(input.oracleMode)) throw new Error(translate('cs', 'error.oracleMode'));
      profile.oracleMode = input.oracleMode || 'thin';
      profile.oracleClientLibDir = text(input.oracleClientLibDir, 2000);
    }
    if (!profile.host || !profile.database || !profile.username) throw new Error(translate('cs', 'error.connectionFields'));
    if (!Number.isInteger(profile.port) || profile.port < 1 || profile.port > 65535) throw new Error(translate('cs', 'error.port'));
  }
  return profile;
}
