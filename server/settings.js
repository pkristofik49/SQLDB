import { translate } from '../shared/i18n.js';
import { validDisabledEngines } from '../shared/database-engines.js';
import { validActivityBar } from '../shared/activity-bar.js';
import { validToolbar } from '../shared/connection-toolbar.js';
import { validDatabaseLabel } from '../shared/database-label.js';
import { settingsDefaults as defaults } from '../shared/settings-defaults.js';
import { validGrid } from '../shared/grid.js';
import { checkWorksheetDirectory } from './worksheet-files.js';
import {
  defaultTypes,
  validTypes,
  queryDefaults,
  validQueryOption,
} from '../shared/explorer-options.js';

export function createSettings(
  db,
  defaultWorksheetDirectory,
  lists,
  libraries,
) {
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
      databaseCategories: lists.categories.list(),
      databaseLocations: lists.locations.list(),
    };
    for (const { name, value } of select.all()) {
      if (Object.hasOwn(defaults, name)) settings[name] = JSON.parse(value);
    }
    const { order } = settings.activityBar;
    if (!order.includes('locations'))
      order.splice(order.indexOf('files') + 1, 0, 'locations');
    // Append newly supported types without reordering saved preferences.
    const types = settings.explorerTypes;
    if (types.order.length < defaultTypes.order.length) {
      types.order = [...new Set([...types.order, ...defaultTypes.order])];
    }
    return settings;
  }

  function saveSetting(name, value) {
    if (
      !Object.hasOwn(defaults, name) ||
      (name === 'disabledEngines' && !validDisabledEngines(value)) ||
      (Object.hasOwn(queryDefaults, name) && !validQueryOption(name, value)) ||
      (name === 'explorerTypes' && !validTypes(value)) ||
      (name === 'connectionToolbar' && !validToolbar(value)) ||
      (name === 'activityBar' && !validActivityBar(value)) ||
      (name === 'databaseLabel' && !validDatabaseLabel(value)) ||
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
  function saveSettings({ values, collections }) {
    const appearance = {};
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [key, value] of Object.entries(values))
        saveSetting(key, value);
      for (const [key, changes] of Object.entries(collections)) {
        const { remove, save, selected } = changes;
        if (Object.hasOwn(lists, key)) {
          for (const id of remove) lists[key].remove(id);
          for (const item of save) lists[key].save(item, existingId(item));
        } else if (Object.hasOwn(libraries, key)) {
          const library = libraries[key];
          let id = selected;
          for (const old of remove) library.deleteTheme(old);
          for (const item of save) {
            const result = library.saveTheme(item, existingId(item));
            if (item.id === selected) id = result.id;
          }
          const themes = library.themes();
          if (!themes.some((item) => item.id === id))
            throw new Error(translate('cs', 'settings.invalid'));
          appearance[key] = { themes, id };
        } else throw new Error(translate('cs', 'settings.invalid'));
      }
      const settings = getSettings();
      db.exec('COMMIT');
      return { settings, appearance };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return { getSettings, saveSetting, saveSettings };
}

function existingId(item) {
  return item.id.startsWith('new-') ? undefined : item.id;
}
