import { translate } from '../shared/i18n.js';
import { validGrid } from '../shared/grid.js';
import { checkWorksheetDirectory } from './worksheet-files.js';

const defaults = {
  example: false,
  showLineNumbers: true,
  separatePackages: true,
  autoConnectOnRun: false,
  worksheetDirectory: '',
  grid: null,
};

export function createSettings(db, defaultWorksheetDirectory, listCategories) {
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
    const settings = {
      ...defaults,
      defaultWorksheetDirectory,
      databaseCategories: listCategories(),
    };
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
    if (name === 'worksheetDirectory' && value) {
      value = checkWorksheetDirectory(value);
      if (value === defaultWorksheetDirectory) value = '';
    }
    upsert.run(name, JSON.stringify(value));
    return getSettings();
  }
  return { getSettings, saveSetting };
}
