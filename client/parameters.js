import { t, locale, formatSessionSql } from './preferences';
import { themeLibrary, syntaxLibrary } from './appearance';
import { settingsDefaults, listDefaults } from '../shared/settings-defaults';
import { defaultGrid, gridFields, dateFormats } from '../shared/grid';
import { fontStyles } from '../shared/font-styles';
import { limits } from '../shared/runtime-limits';
import { queryRange, queryDefaults } from '../shared/explorer-options';
import {
  typography,
  colorFields,
  syntaxFields,
  defaultValue,
} from '../shared/themes';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = (value) => JSON.parse(JSON.stringify(value));
const sectionKeys = {
  disabledEngines: 'settings.engines',
  example: 'settings.general',
  showLineNumbers: 'editor.title',
  autoConnectOnRun: 'editor.title',
  worksheetDirectory: 'editor.title',
  separatePackages: 'settings.explorer',
  autoLoadObjects: 'settings.explorer',
  explorerTypes: 'settings.explorer',
  connectionToolbar: 'labels.title',
  clonePasswordsOnTargetChange: 'labels.title',
  activityBar: 'bar.title',
  databaseLabel: 'labels.title',
};
const labels = {
  connectionToolbar: 'toolbar.title',
  activityBar: 'bar.title',
  databaseLabel: 'labels.format',
  explorerTypes: 'settings.types',
};
const browserFields = {
  locale: ['settings.language', 'en', locale, ['cs', 'en']],
  formatSessionSql: ['monitor.format', false, formatSessionSql],
};

export function parameters(props, info, editLibrary) {
  const { settings, current, appearance, browser } = props;
  const rows = [];
  function add(key, name, value, initial, saved, options = {}) {
    const changed = !same(value, initial);
    const pending = !same(value, saved);
    const source =
      options.source ??
      (info.stored?.includes(key) || !same(saved, initial)
        ? 'sqlite'
        : 'default');
    rows.push({
      key,
      name,
      value,
      initial,
      changed,
      pending,
      ...options,
      source: pending ? 'draft' : source,
    });
  }
  for (const [key, initial] of Object.entries(settingsDefaults)) {
    if (key === 'grid') continue;
    const query = Object.hasOwn(queryDefaults, key);
    const folder = key === 'worksheetDirectory';
    const options = {
      section: sectionKeys[key] ?? 'settings.queries',
      reset: () => {
        settings[key] = copy(initial);
      },
      ...(folder ? { fallback: settings.defaultWorksheetDirectory } : {}),
      ...(query ? { range: queryRange(key) } : {}),
      ...(query || typeof initial === 'boolean'
        ? {
            set: (v) => {
              settings[key] = v;
            },
          }
        : {}),
    };
    add(
      key,
      t(labels[key] ?? 'settings.' + key),
      settings[key] ?? initial,
      initial,
      current[key] ?? initial,
      options,
    );
  }
  for (const [key, initial] of Object.entries(listDefaults)) {
    const section =
      key === 'databaseCategories' ? 'categories.title' : 'locations.title';
    const names = (items) => (items ?? []).map((item) => item.name);
    // These are referenced records. Removal must go through the list editor.
    add(key, t(section), names(settings[key]), initial, names(current[key]), {
      section,
      source: 'sqlite',
    });
  }
  for (const [field, initial] of Object.entries(defaultGrid)) {
    const set = (value) => {
      settings.grid = { ...defaultGrid, ...settings.grid, [field]: value };
    };
    const reset = () => {
      set(initial);
      if (
        Object.keys(defaultGrid).every(
          (k) => settings.grid[k] === defaultGrid[k],
        )
      )
        settings.grid = null;
    };
    add(
      'grid.' + field,
      t(`grid.${field}`),
      settings.grid?.[field] ?? initial,
      initial,
      current.grid?.[field] ?? initial,
      {
        section: 'grid.title',
        range: gridFields[field],
        choices:
          field === 'fontStyle'
            ? fontStyles
            : field === 'dateFormat'
              ? dateFormats
              : null,
        source: current.grid && field in current.grid ? 'sqlite' : 'default',
        set,
        reset,
      },
    );
  }
  for (const [key, [label, initial, live, choices]] of Object.entries(
    browserFields,
  )) {
    const set = (v) => {
      browser[key] = v;
    };
    add(key, t(label), browser[key], initial, live.value, {
      source: 'browser',
      choices,
      set,
      reset: () => set(initial),
    });
  }
  for (const [key, config] of Object.entries(info.startup ?? {})) {
    const { value, initial } = config;
    add(key, t(`parameters.${key}`), value, initial, value, {
      source: info.inferred ? 'inferred' : 'server',
      restart: true,
      range: key === 'PORT' ? { min: 1, max: 65535 } : null,
    });
  }
  for (const [key, value] of Object.entries(limits)) {
    add('limits.' + key, t(`parameters.${key}`), value, value, value, {
      source: 'fixed',
    });
  }

  // Only the active theme and syntax palette affect this workspace.
  for (const [group, library] of [
    ['themes', themeLibrary],
    ['palettes', syntaxLibrary],
  ]) {
    const syntax = group === 'palettes';
    const section = syntax ? 'palette.title' : 'display.title';
    const state = appearance[group];
    const active = (s) => s.items.find((item) => item.id === s.selected);
    const item = state ? active(state) : library.active.value;
    if (!item) continue;
    const original = library.list.value.find((i) => i.id === item.id);
    const writable = () => {
      if (!appearance[group]) editLibrary(group);
      return appearance[group];
    };
    const items = state?.items ?? library.list.value;
    const base = library.presets[0];
    add(
      group + '.selected',
      t(section),
      item.id,
      base.id,
      library.active.value.id,
      {
        source: 'browser',
        section,
        choices: items.map((i) => i.id),
        label: (id) => library.name(items.find((i) => i.id === id) ?? base),
        set: (id) => {
          writable().selected = id;
        },
        reset: () => {
          writable().selected = base.id;
        },
      },
    );
    const fields = syntax
      ? Object.keys(syntaxFields).flatMap((k) => [
          k,
          k + '-bold',
          k + '-italic',
        ])
      : [...Object.keys(typography), ...Object.keys(colorFields)];
    for (const field of fields) {
      const suffix = syntax && field.match(/-(bold|italic)$/);
      const label = suffix
        ? t(`display.${field.slice(0, -suffix[0].length)}`) +
          ' · ' +
          t(`font.${suffix[1]}`)
        : t(`display.${field}`);
      const initial =
        field === 'codeSize' && matchMedia('(max-width: 900px)').matches
          ? 13
          : defaultValue(item.base, field);
      const reset = () => {
        delete active(writable()).values[field];
      };
      const choices = typography[field];
      add(
        group + '.' + field,
        label,
        item.values[field] ?? initial,
        initial,
        original?.values[field] ?? initial,
        {
          section,
          choices,
          reset,
          source: original?.values[field] !== undefined ? 'sqlite' : 'default',
          color: !choices && !suffix,
          set: (v) => {
            active(writable()).values[field] = v;
          },
        },
      );
    }
  }
  return rows;
}
