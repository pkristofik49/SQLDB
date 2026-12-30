import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createThemes } from '../server/themes.js';
import assert from 'node:assert/strict';
import { composite, readableColor } from '../src/contrast.js';
import { validSyntax, validAttribute } from '../shared/themes.js';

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
      for (const p of [list[0], list[2]])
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
