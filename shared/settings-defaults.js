import { defaultActivityBar } from './activity-bar.js';
import { defaultToolbar } from './connection-toolbar.js';
import { defaultDatabaseLabel } from './database-label.js';
import { defaultTypes, queryDefaults } from './explorer-options.js';

export const settingsDefaults = {
  ...queryDefaults,
  disabledEngines: [],
  explorerTypes: defaultTypes,
  autoLoadObjects: true,
  connectionToolbar: defaultToolbar,
  clonePasswordsOnTargetChange: false,
  activityBar: defaultActivityBar,
  databaseLabel: defaultDatabaseLabel,
  example: false,
  showLineNumbers: true,
  separatePackages: true,
  autoConnectOnRun: false,
  worksheetDirectory: '',
  grid: null,
};

export const listDefaults = {
  databaseCategories: ['DEV', 'ACC', 'PROD'],
  databaseLocations: ['LOCAL'],
};

export const startupDefaults = { PORT: 3001, SQLDB_DATA_DIR: 'data' };
