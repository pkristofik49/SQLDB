import { translate } from '../shared/i18n.js';
import { validGrid } from '../shared/grid.js';

const defaults = {
  example: false,
  showLineNumbers: true,
  autoConnectOnRun: false,
  grid: null,
};

export function createSettings(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      name TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);
  const select = db.prepare('SELECT name, value FROM app_settings');
  const upsert = db.prepare(`
    INSERT INTO app_settings(name, value) VALUES (?, ?)
    ON CONFLICT(name) DO UPDATE SET value = excluded.value
  `);

  function getSettings() {
    const settings = { ...defaults };
    for (const { name, value } of select.all()) {
      if (Object.hasOwn(defaults, name)) settings[name] = JSON.parse(value);
    }
    return settings;
  }

  function saveSetting(name, value) {
    if (
      !Object.hasOwn(defaults, name) ||
      (name === 'grid'
        ? value !== null && !validGrid(value)
        : typeof value !== typeof defaults[name])
    )
      throw new Error(translate('cs', 'settings.invalid'));
    upsert.run(name, JSON.stringify(value));
    return getSettings();
  }
  return { getSettings, saveSetting };
}
