import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createThemes } from '../server/themes.js';
import assert from 'node:assert/strict';
import { composite, readableColor } from '../client/contrast.js';
import { validSyntax, validAttribute } from '../shared/themes.js';

test('new theme bases preserve old edits, IDs and the sequence', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE display_themes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT,
        base TEXT NOT NULL CHECK (base IN ('dark','light')),
        attributes TEXT NOT NULL
      );
      INSERT INTO display_themes VALUES
        (1,NULL,'dark','{"uiSize":17}'), (2,NULL,'light','{}'),
        (7,'Mine','light','{"codeSize":19}'), (20,'Old','dark','{}');
      DELETE FROM display_themes WHERE id=20;
    `);
    const store = createThemes(db);
    const list = store.themes();
    assert.equal(list.length, 7);
    assert.equal(list[0].values.uiSize, 17);
    assert.deepEqual(list.at(-1), {
      id: '7',
      name: 'Mine',
      base: 'light',
      values: { codeSize: 19 },
    });
    const copy = { name: 'Evening', base: 'darkPlum', values: {} };
    const result = store.saveTheme(copy);
    assert.ok(Number(result.id) > 20);
    assert.deepEqual(createThemes(db).themes(), result.themes);
    assert.equal(store.deleteTheme(result.id).id, 'darkPlum');
  } finally {
    db.close();
  }
});

test('existing token overrides move into separate palettes only once', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const themes = createThemes(db);
    const old = JSON.stringify({
      'sql-type': '#223344',
      'sql-background': '#121212',
    });
    db.prepare("UPDATE display_themes SET attributes=? WHERE base='dark'").run(
      old,
    );
    db.prepare(
      'INSERT INTO display_themes(name,base,attributes) ' +
        "VALUES ('Night','dark',?)",
    ).run(old);
    for (let i = 0; i < 2; i++) {
      const palettes = createThemes(db, true).themes();
      assert.equal(palettes.length, 4);
      assert.equal(palettes[3].name, 'Night');
      for (const p of [palettes[0], palettes[3]])
        assert.deepEqual(p.values, { 'sql-type': '#223344' });
      const list = themes.themes();
      for (const p of [list[0], list.find((item) => item.name === 'Night')])
        assert.deepEqual(p.values, { 'sql-background': '#121212' });
    }
  } finally {
    db.close();
  }
});

test('invert matching colors and preserve legible colors', () => {
  assert.equal(readableColor('#ffffff', '#ffffff'), '#000000');
  assert.equal(readableColor('#000000', '#000000'), '#ffffff');
  assert.equal(readableColor('#000000', '#111a15'), '#ffffff');
  assert.equal(readableColor('#ffffff', '#fbfdfb'), '#000000');
  assert.equal(readableColor('#183fc4', '#fbfdfb'), '#183fc4');
  assert.equal(readableColor('#cb9cff', '#111a15'), '#cb9cff');
  assert.equal(composite('#00000000', '#ffffff'), '#ffffff');
  assert.equal(readableColor('#ffffff00', '#111a15'), '#ffffff');
  const adjusted = readableColor('#0000ff', '#111a15');
  assert.notEqual(adjusted, '#0000ff');
  assert.equal(readableColor(adjusted, '#111a15'), adjusted);
});
test('SQL colors and editor backgrounds belong to different settings', () => {
  assert.equal(validSyntax('sql-background', '#123456'), false);
  assert.equal(validSyntax('sql-text-bold', true), true);
  assert.equal(validSyntax('sql-text-bold', '#123456'), false);
  assert.equal(validSyntax('sql-type', '#abcdef'), true);
  assert.equal(validAttribute('sql-type', '#abcdef'), false);
  assert.equal(validAttribute('sql-background', '#abcdef'), true);
});
