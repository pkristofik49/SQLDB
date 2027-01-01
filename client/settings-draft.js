import { ref, watch } from 'vue';
import { themeLibrary, syntaxLibrary } from './appearance';
import { api } from './api';
import { locale, formatSessionSql, t } from './preferences';
import { confirmAction } from './dialog';
import { databaseNames } from '../shared/database-engines';

const libraries = { themes: themeLibrary, palettes: syntaxLibrary };
const lists = {
  databaseCategories: 'categories',
  databaseLocations: 'locations',
};
const clone = (value) => JSON.parse(JSON.stringify(value));
const differs = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
let sequence = 0;
export const draftId = () => 'new-' + ++sequence;

function changes(original, items) {
  const previous = new Map(original.map((item) => [item.id, item]));
  const ids = new Set(items.map((item) => item.id));
  return {
    remove: [...previous.keys()].filter((id) => !ids.has(id)),
    save: items.filter((item) => differs(previous.get(item.id), item)),
  };
}

export function useSettingsDraft(current) {
  const settings = ref(null);
  const appearance = ref({});
  const browser = ref({
    locale: locale.value,
    formatSessionSql: formatSessionSql.value,
  });
  let initial;
  const originals = {};
  watch(
    current,
    (value) => {
      if (value && !settings.value) {
        initial = clone(value);
        settings.value = clone(initial);
      }
    },
    { immediate: true },
  );

  function editLibrary(key) {
    const library = libraries[key];
    originals[key] = {
      items: library.list.value,
      selected: library.active.value.id,
    };
    appearance.value[key] = clone(originals[key]);
  }
  async function commit() {
    const values = {};
    const collections = {};
    for (const [key, value] of Object.entries(settings.value)) {
      const original = initial[key];
      if (!differs(value, original)) continue;
      if (lists[key]) collections[lists[key]] = changes(original, value);
      else values[key] = value;
    }
    for (const [key, { items, selected }] of Object.entries(appearance.value)) {
      const original = originals[key];
      const diff = changes(original.items, items);
      if (
        diff.save.length ||
        diff.remove.length ||
        original.selected !== selected
      )
        collections[key] = { ...diff, selected };
    }
    if (Object.keys(values).length || Object.keys(collections).length) {
      const save = (closeSessions = undefined) =>
        api('/settings', {
          method: 'PUT',
          body: { values, collections, closeSessions },
        });
      let result;
      try {
        result = await save();
      } catch (e) {
        if (e.status !== 409 || !e.affected?.length) throw e;
        const names = e.affected.map(({ type }) => databaseNames[type]);
        const message = t('settings.disconnectEngines', {
          names: [...new Set(names)].join(', '),
          count: e.affected.length,
        });
        if (!(await confirmAction(message, 'settings.disableEngines')))
          return false;
        result = await save(e.affected.map(({ id }) => id));
      }
      current.value = result.settings;
      for (const [key, { themes, id }] of Object.entries(result.appearance))
        libraries[key].apply(themes, id);
    }
    locale.value = browser.value.locale;
    formatSessionSql.value = browser.value.formatSessionSql;
    return true;
  }
  return { settings, appearance, browser, editLibrary, commit };
}
