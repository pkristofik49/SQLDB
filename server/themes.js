import { translate } from '../shared/i18n.js';
import { builtins, validAttribute } from '../shared/themes.js';

function invalid(key = 'error.themeInvalid') {
  throw new Error(translate('cs', key));
}

export function createThemes(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS display_themes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      base TEXT NOT NULL CHECK (base IN ('dark','light')),
      attributes TEXT NOT NULL
    );
  `);
  const seed = db.prepare(
    'INSERT INTO display_themes (base, attributes) VALUES (?, ?)',
  );
  for (const { base } of builtins) {
    const exists = db.prepare(
      'SELECT id FROM display_themes WHERE name IS NULL AND base=?',
    );
    if (!exists.get(base)) seed.run(base, '{}');
  }
  const read = db.prepare('SELECT * FROM display_themes ORDER BY id');
  function themes() {
    return read.all().map(({ id, name, base, attributes }) => ({
      id: name === null ? base : String(id),
      name,
      base,
      values: JSON.parse(attributes),
    }));
  }
  function lookup(id) {
    const row = read
      .all()
      .find(
        (item) => (item.name === null ? item.base : String(item.id)) === id,
      );
    if (!row) invalid('error.themeMissing');
    return row;
  }

  return {
    themes,
    saveTheme(input, id) {
      const row = id == null ? null : lookup(id);
      const { name, base, values } = input ?? {};
      if (
        !['light', 'dark'].includes(base) ||
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.entries(values).some(([k, v]) => !validAttribute(k, v))
      )
        invalid();
      const builtin = row?.name === null;
      if (builtin) {
        if (row.base !== base || name != null) invalid();
      } else {
        if (typeof name !== 'string' || !name.trim() || name.length > 60)
          invalid('error.themeName');
        const normalized = name.trim().toLowerCase();
        const names = ['cs', 'en'].flatMap((lang) =>
          builtins.map((b) => translate(lang, 'settings.' + b.base)),
        );
        for (const item of themes())
          if (item.name && item.id !== id) names.push(item.name);
        if (names.some((n) => n.toLowerCase() === normalized))
          invalid('error.themeDuplicate');
      }
      const result = db
        .prepare(
          `
        INSERT INTO display_themes (id, name, base, attributes)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,
          base=excluded.base, attributes=excluded.attributes
        RETURNING id
      `,
        )
        .get(
          row?.id ?? null,
          builtin ? null : name.trim(),
          base,
          JSON.stringify(values),
        );
      return { id: builtin ? base : String(result.id), themes: themes() };
    },
    deleteTheme(id) {
      const row = lookup(id);
      if (row.name === null) invalid();
      db.prepare('DELETE FROM display_themes WHERE id=?').run(row.id);
      return { id: row.base, themes: themes() };
    },
  };
}
