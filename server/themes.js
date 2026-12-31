import { translate } from '../shared/i18n.js';
import {
  builtins,
  palettes,
  paletteLabels,
  validSyntax,
  validAttribute,
} from '../shared/themes.js';

export function createThemes(db, syntax = false) {
  function invalid(key = 'error.themeInvalid') {
    const message = syntax ? key.replace('theme', 'palette') : key;
    throw new Error(translate('cs', message));
  }
  const table = syntax ? 'syntax_palettes' : 'display_themes';
  const presets = syntax ? palettes : builtins;
  const valid = syntax ? validSyntax : validAttribute;
  const allowed = presets.map((p) => "'" + p.base + "'").join(',');
  const schema = `
    CREATE TABLE IF NOT EXISTS ${table} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      base TEXT NOT NULL CHECK (base IN (${allowed})),
      attributes TEXT NOT NULL
    );
  `;
  if (!syntax) upgradeThemes(db, schema);
  db.exec(schema);
  const seed = db.prepare(
    `INSERT INTO ${table} (base, attributes) VALUES (?, ?)`,
  );
  for (const { base } of presets) {
    const exists = db.prepare(
      `SELECT id FROM ${table} WHERE name IS NULL AND base=?`,
    );
    if (!exists.get(base)) seed.run(base, '{}');
  }
  if (syntax) separateSyntax(db);
  const read = db.prepare(
    `SELECT * FROM ${table} ORDER BY name IS NOT NULL, id`,
  );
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
        !presets.some((p) => p.base === base) ||
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.entries(values).some(([k, v]) => !valid(k, v))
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
          presets.map((b) =>
            translate(
              lang,
              syntax ? paletteLabels[b.base] : 'settings.' + b.base,
            ),
          ),
        );
        for (const item of themes())
          if (item.name && item.id !== id) names.push(item.name);
        if (names.some((n) => n.toLowerCase() === normalized))
          invalid('error.themeDuplicate');
      }
      const result = db
        .prepare(
          `
        INSERT INTO ${table} (id, name, base, attributes)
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
      db.prepare(`DELETE FROM ${table} WHERE id=?`).run(row.id);
      return { id: row.base, themes: themes() };
    },
  };
}

// SQLite cannot extend the original CHECK constraint in place.
function upgradeThemes(db, schema) {
  const current = db
    .prepare("SELECT sql FROM sqlite_schema WHERE name='display_themes'")
    .get();
  if (!current || builtins.every((p) => current.sql.includes(`'${p.id}'`)))
    return;
  db.exec('SAVEPOINT extend_themes');
  try {
    db.exec(`
      ALTER TABLE display_themes RENAME TO previous_themes;
      ${schema}
      INSERT INTO display_themes (id, name, base, attributes)
        SELECT id, name, base, attributes FROM previous_themes;
      UPDATE sqlite_sequence SET seq = MAX(seq, COALESCE(
        (SELECT seq FROM sqlite_sequence WHERE name='previous_themes'), 0
      )) WHERE name='display_themes';
      DROP TABLE previous_themes;
      RELEASE extend_themes;
    `);
  } catch (error) {
    db.exec('ROLLBACK TO extend_themes; RELEASE extend_themes');
    throw error;
  }
}

// Keep edits made before syntax palettes were independent. An existing
// custom theme gets its own palette only if it contained token overrides.
function separateSyntax(db) {
  const rows = db.prepare('SELECT * FROM display_themes').all();
  db.exec('SAVEPOINT split_syntax');
  try {
    for (const row of rows) {
      const values = JSON.parse(row.attributes);
      const moved = Object.fromEntries(
        Object.entries(values).filter(([key, value]) =>
          validSyntax(key, value),
        ),
      );
      if (!Object.keys(moved).length) continue;
      if (row.name === null)
        db.prepare(
          'UPDATE syntax_palettes SET attributes=? ' +
            'WHERE name IS NULL AND base=?',
        ).run(JSON.stringify(moved), row.base);
      else
        db.prepare(
          'INSERT INTO syntax_palettes(name,base,attributes) ' +
            'VALUES (?,?,?)',
        ).run(row.name, row.base, JSON.stringify(moved));
      for (const key of Object.keys(moved)) delete values[key];
      db.prepare('UPDATE display_themes SET attributes=? WHERE id=?').run(
        JSON.stringify(values),
        row.id,
      );
    }
    db.exec('RELEASE split_syntax');
  } catch (e) {
    db.exec('ROLLBACK TO split_syntax; RELEASE split_syntax');
    throw e;
  }
}
