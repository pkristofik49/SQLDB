import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { messages, translate, translateMessage } from '../shared/i18n.js';
import { objectKinds, buildObjectTree } from '../client/explorer.js';
import {
  builtins,
  colorFields,
  colorGroups,
  syntaxFields,
  typography,
  validAttribute,
} from '../shared/themes.js';

test('project Git errors follow the interface language', () => {
  for (const key of ['projects.gitPuttyHost', 'projects.gitKeyUnreadable']) {
    assert.equal(translateMessage('en', messages.cs[key]), messages.en[key]);
    assert.equal(translateMessage('cs', messages.en[key]), messages.cs[key]);
  }
});

test('all theme colors are editable, valid and translated', () => {
  for (const key of [
    ...Object.keys(colorGroups),
    ...Object.keys(colorFields),
    ...Object.keys(typography),
    ...Object.keys(syntaxFields),
  ]) {
    assert.ok(messages.cs['display.' + key], key);
    assert.ok(messages.en['display.' + key], key);
  }
  for (const [key, values] of Object.entries(colorFields)) {
    assert.equal(values.length, builtins.length);
    for (const value of values) assert.ok(validAttribute(key, value), key);
  }
  for (const root of ['client', 'demo']) {
    for (const file of readdirSync(root, { recursive: true })) {
      if (!/\.(css|vue)$/.test(file)) continue;
      const source = readFileSync(join(root, file), 'utf8');
      for (const [, key] of source.matchAll(/var\(\s*--(theme-[\w-]+)/g))
        assert.ok(colorFields[key], file + ' ' + key);
    }
  }
});

test(
  'English has every Czech key and the same ' + 'interpolation ' + 'parameters',
  () => {
    assert.deepEqual(
      Object.keys(messages.en).sort(),
      Object.keys(messages.cs).sort(),
    );
    const params = (text) =>
      [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const key of Object.keys(messages.cs)) {
      assert.ok(messages.en[key].trim(), `Missing English text: ${key}`);
      assert.deepEqual(params(messages.en[key]), params(messages.cs[key]), key);
    }
  },
);

test(
  'all literal translation keys referenced by ' +
    'components and object types ' +
    'exist',
  () => {
    const files = [];
    function collect(directory) {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) collect(path);
        else if (/\.(js|vue)$/.test(path)) files.push(path);
      }
    }
    collect('client');
    collect('demo');
    collect('server');
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/\bt\(\s*['"]([^'"]+)['"]/g))
        assert.ok(messages.cs[match[1]], `${file}: ${match[1]}`);
      for (const match of source.matchAll(
        /\btranslate\(\s*['"]cs['"],\s*['"]([^'"]+)['"]/g,
      ))
        assert.ok(messages.cs[match[1]], `${file}: ${match[1]}`);
    }
    for (const kind of Object.values(objectKinds))
      assert.ok(messages.en[kind.labelKey]);
  },
);

test(
  'interpolation preserves supplied values and ' + 'falls back predictably',
  () => {
    assert.equal(
      translate('en', 'connections.connectedTo', { name: 'My <DB> $&' }),
      'Connected to My <DB> $&',
    );
    assert.equal(translate('unknown', 'common.close'), 'Zavřít');
    assert.equal(translate('en', 'not.a.key'), 'not.a.key');
  },
);

test(
  'application errors translate both ways while ' +
    'Oracle details remain ' +
    'intact',
  () => {
    const details =
      'NJS-116: password verifier type 0x939 is not ' +
      'supported by node-oracledb in Thin ' +
      'mode';
    const canonical = `${details}\n${messages.cs['error.oracleThick']}`;
    const english = translateMessage('en', canonical);
    assert.equal(english, `${details}\n${messages.en['error.oracleThick']}`);
    assert.equal(translateMessage('cs', english), canonical);
    assert.equal(
      translateMessage('en', 'ORA-00942: table or view does not exist'),
      'ORA-00942: table or view does not exist',
    );
  },
);

test('directory errors from both server versions follow the UI locale', () => {
  const legacy = 'Skupina s tímto názvem již existuje.';
  const current = 'Složka s tímto názvem již existuje.';
  for (const message of [legacy, current]) {
    assert.equal(translateMessage('cs', message), current);
    assert.equal(
      translateMessage('en', message),
      'A directory with this name already exists.',
    );
  }
});

test(
  'explorer search follows the chosen language ' +
    'without modifying catalog ' +
    'identifiers',
  () => {
    const objects = [
      { schema: 'APP', name: 'ZAKAZNICI', type: 'TABLE' },
      { schema: 'APP', name: 'POHLED_ZAKAZNICI', type: 'VIEW' },
    ];
    const tree = buildObjectTree(objects, {
      databaseType: 'oracle',
      search: 'Views',
      locale: 'en',
    });
    assert.equal(
      tree[0].groups.find((group) => group.type === 'VIEW').items[0].name,
      'POHLED_ZAKAZNICI',
    );
    assert.deepEqual(objects[0], {
      schema: 'APP',
      name: 'ZAKAZNICI',
      type: 'TABLE',
    });
  },
);
