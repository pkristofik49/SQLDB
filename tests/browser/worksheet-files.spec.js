import { test, expect } from './fixtures';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const demoFile = /^sqleditor_\d+\.sql$/;
const demoPath = (root, doc) =>
  join(root, 'Demo_·_E-shop', 'SQLite', doc.fileName);

async function open(page) {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  return page.locator('.code-input');
}
const index = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('sqldb-tabs')));
async function saved(page) {
  await expect(page.locator('.query-tab.active .unsaved-dot')).toHaveAttribute(
    'title',
    /Uloženo v .*\.sql/,
  );
}
test('choose a folder for new worksheets and restore the default', async ({
  page,
}) => {
  const initial = await (await page.request.get('/api/settings')).json();
  const reset = (value) =>
    page.request.put('/api/settings/worksheetDirectory', { data: { value } });
  const dialog = page.locator('.app-settings');
  const folder = dialog.getByLabel('Výchozí složka pro SQL okna');
  const settings = async () => {
    await page
      .locator('.activity-bottom')
      .getByRole('button', {
        name: 'Nastavení',
        exact: true,
      })
      .click();
    await dialog.getByRole('button', { name: 'SQL editor' }).click();
  };
  const name = 'SQL test ' + Date.now();
  const custom = join(initial.defaultWorksheetDirectory, name);
  try {
    await reset('');
    const editor = await open(page);
    await saved(page);
    await settings();
    await expect(folder).toHaveValue(initial.defaultWorksheetDirectory);
    await dialog.getByRole('button', { name: 'Vybrat složku' }).click();
    const picker = page.locator('.directory-picker');
    await picker.getByRole('button', { name: 'Nová složka' }).click();
    await picker.getByLabel('Název nové složky').fill(name);
    await picker.getByRole('button', { name: 'Vytvořit' }).click();
    await picker.getByRole('button', { name: 'Vybrat tuto složku' }).click();
    await expect(folder).toHaveValue(custom);
    await dialog.getByRole('button', { name: 'Uložit změny' }).click();
    await page.locator('.new-tab-button').click();
    await editor.fill('SELECT 981;');
    await saved(page);
    const [, doc] = await index(page);
    expect(doc.fileName).toBe('sqleditor_1.sql');
    const path = demoPath(custom, doc);
    expect(await readFile(path, 'utf8')).toBe('SELECT 981;');
    await page.reload();
    await expect(editor).toHaveValue('SELECT 981;');
    await expect(
      page.locator('.query-tab.active .unsaved-dot'),
    ).toHaveAttribute('title', 'Uloženo v ' + path);
    await settings();
    await expect(folder).toHaveValue(custom);
    await dialog.screenshot({ path: 'test-results/worksheet-folder.png' });
    await dialog.getByRole('button', { name: 'Obnovit výchozí' }).click();
    await expect(folder).toHaveValue(initial.defaultWorksheetDirectory);
    await dialog.getByRole('button', { name: 'Uložit změny' }).click();
    await expect(dialog).toBeHidden();
    await editor.fill('SELECT 982;');
    await saved(page);
    expect(await readFile(path, 'utf8')).toBe('SELECT 982;');
  } finally {
    await reset(initial.worksheetDirectory);
  }
});

test('unassigned SQL stays in the root and updates File Explorer 2', async ({
  page,
}) => {
  const config = await (await page.request.get('/api/settings')).json();
  const root = config.worksheetDirectory || config.defaultWorksheetDirectory;
  await page.addInitScript(() => {
    if (!localStorage.getItem('sqldb-tabs'))
      localStorage.setItem('sqldb-tabs', JSON.stringify([{ sql: '' }]));
  });
  await page.goto('/');
  const tab = page.locator('.query-tab.active [role=tab]');
  const editor = page.locator('.code-input');
  await expect(page.locator('.worksheet-binding select')).toBeVisible();
  await page.locator('[data-item="locations"]').click();
  const tree = page.locator('.location-files');
  await expect(tree.getByRole('treeitem', { name: 'SQLDB' })).toBeVisible();
  await editor.fill('SELECT 7;');
  await saved(page);
  const [doc] = await index(page);
  expect(await readFile(join(root, doc.fileName), 'utf8')).toBe('SELECT 7;');
  const item = (name) => tree.getByRole('treeitem', { name, exact: true });
  await expect(item(doc.fileName).locator('.live-dot')).toBeVisible();
  await tab.dblclick();
  const name = 'Unbound ' + Date.now();
  await page.locator('.action-dialog input').fill(name);
  await page.keyboard.press('Enter');
  await expect(item(name + '.sql').locator('.live-dot')).toBeVisible();
  await expect(item(doc.fileName)).toHaveCount(0);
  await page.reload();
  await expect(tab).toHaveText(name);
  await expect(editor).toHaveValue('SELECT 7;');
});

test('binding an unassigned draft gives it a database filename', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('sqldb-tabs'))
      localStorage.setItem(
        'sqldb-tabs',
        JSON.stringify([{ sql: 'SELECT 94;' }]),
      );
  });
  await page.goto('/');
  await saved(page);
  const [unbound] = await index(page);
  expect(unbound.fileName).toMatch(demoFile);
  await page.locator('.worksheet-binding select').selectOption('demo-sqlite');
  await expect(page.locator('.worksheet-binding select')).toHaveCount(0);
  await saved(page);
  const [bound] = await index(page);
  expect(bound.fileName).toMatch(demoFile);
  expect(bound.file).not.toBe(unbound.file);
  await page.reload();
  await expect(page.locator('.code-input')).toHaveValue('SELECT 94;');
  await saved(page);
  expect((await index(page))[0].file).toBe(bound.file);
});

test('file drafts, conflict protection and closing all tab levels', async ({
  page,
}) => {
  const editor = await open(page);
  await saved(page);
  const puts = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().includes('worksheet-files'))
      puts.push(r.postDataJSON().sql);
  });
  await editor.fill('SELECT');
  await editor.fill('SELECT 345;');
  await saved(page);
  expect(puts).toEqual(['SELECT 345;']);
  const [first] = await index(page);
  expect(first.fileName).toMatch(demoFile);
  expect(first).not.toHaveProperty('sql');
  const path = '/api/worksheet-files/' + first.file;
  expect((await (await page.request.get(path)).json()).sql).toBe('SELECT 345;');
  await page.request.put(path, {
    data: { sql: 'external', revision: first.revision },
  });
  await editor.fill('SELECT 346;');
  await saved(page);
  expect((await index(page))[0].file).not.toBe(first.file);
  expect((await (await page.request.get(path)).json()).sql).toBe('external');
  await page.locator('.new-tab-button').click();
  await editor.fill('SELECT 789;');
  await page.reload();
  await expect(editor).toHaveValue('SELECT 789;');
  await page.locator('.query-tab [role=tab]').first().click();
  await expect(editor).toHaveValue('SELECT 346;');
  await page.locator('.query-tab .tab-close').first().click();
  await page.locator('.action-dialog .primary').click();
  await expect(page.locator('.query-tab')).toHaveCount(1);
  await page.locator('.query-tab .tab-close').click();
  await page.locator('.action-dialog .primary').click();
  await expect(editor).toHaveCount(0);
  await page.locator('.connection-tabs .tab-close').first().click();
  await expect(page.locator('.connection-tab')).toHaveCount(0);
  await page.locator('.project-tabs .tab-close').first().click();
  await expect(page.locator('.project-tabs [role=tab]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.result-empty .button')).toBeVisible();
  await expect(editor).toHaveCount(0);
  await page.locator('.result-empty .button').click();
  await expect(editor).toBeVisible();
});
test('rename empty and saved SQL tabs without overwriting files', async ({
  page,
}) => {
  const config = await (await page.request.get('/api/settings')).json();
  const root = config.worksheetDirectory || config.defaultWorksheetDirectory;
  const name = 'Rename ' + Date.now();
  const response = await page.request.post('/api/projects', {
    data: { name, connectionIds: ['demo-sqlite'] },
  });
  const project = await response.json();
  try {
    const editor = await open(page);
    await page.getByRole('tab', { name, exact: true }).click();
    const tab = page.locator('.query-tab.active [role=tab]');
    const dialog = page.locator('.action-dialog');
    const input = dialog.getByRole('textbox');
    const enter = async (value) => {
      await input.fill(value);
      await input.press('Enter');
    };
    await expect(tab).toHaveText('sqleditor_1');
    await editor.fill('   ');
    await tab.dblclick();
    await expect(input).toHaveValue('sqleditor_1');
    await enter('../bad');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await enter('Přehled.sql');
    await expect(tab).toHaveText('Přehled');
    await page.reload();
    await expect(tab).toHaveText('Přehled');
    expect(existsSync(join(root, name))).toBe(false);
    await editor.fill('SELECT 110;');
    await saved(page);
    const file = (fileName) => demoPath(join(root, name), { fileName });
    expect(await readFile(file('Přehled.sql'), 'utf8')).toBe('SELECT 110;');
    await writeFile(file('existing.sql'), 'untouched');
    await tab.dblclick();
    await enter('existing');
    await expect(dialog.getByRole('alert')).toContainText('už používá');
    expect(await readFile(file('existing.sql'), 'utf8')).toBe('untouched');
    await enter('Report');
    await expect(tab).toHaveText('Report');
    expect(existsSync(file('Přehled.sql'))).toBe(false);
    await page.reload();
    await expect(tab).toHaveText('Report');
    await expect(editor).toHaveValue('SELECT 110;');
    await editor.fill('SELECT 111;');
    await saved(page);
    expect(await readFile(file('Report.sql'), 'utf8')).toBe('SELECT 111;');
  } finally {
    await page.request.delete('/api/projects/' + project.id, { data: {} });
  }
});

test('project worksheets use their project folder after reload', async ({
  page,
}) => {
  const settings = await (await page.request.get('/api/settings')).json();
  const root =
    settings.worksheetDirectory || settings.defaultWorksheetDirectory;
  const name = 'Příprava SQL ' + Date.now();
  const response = await page.request.post('/api/projects', {
    data: { name, connectionIds: ['demo-sqlite'] },
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  const startup = Promise.withResolvers();
  try {
    const editor = await open(page);
    await page.getByRole('tab', { name, exact: true }).click();
    const tabs = page.locator('.query-tab [role=tab]');
    await expect(tabs).toHaveText(['sqleditor_1']);
    await page.locator('.new-tab-button').click();
    await expect(tabs).toHaveText(['sqleditor_1', 'sqleditor_2']);
    expect(existsSync(join(root, name))).toBe(false);
    await editor.fill('SELECT 9222;');
    await saved(page);
    const second = demoPath(join(root, name), {
      fileName: 'sqleditor_2.sql',
    });
    expect(await readFile(second, 'utf8')).toBe('SELECT 9222;');
    await tabs.first().click();
    await editor.fill('SELECT 921;');
    await saved(page);
    const doc = (await index(page)).find((d) => d.projectId === project.id);
    expect(doc.fileName).toBe('sqleditor_1.sql');
    const path = demoPath(join(root, name), doc);
    expect(await readFile(path, 'utf8')).toBe('SELECT 921;');
    await page.route('**/api/connections', async (route) => {
      await startup.promise;
      await route.continue();
    });
    await page.reload();
    await expect(editor).toHaveValue('SELECT 921;');
    await expect(
      page.locator('.query-tab.active .unsaved-dot'),
    ).toHaveAttribute('title', 'Uloženo v ' + path);
    await editor.fill('SELECT 922;');
    await expect.poll(() => readFile(path, 'utf8')).toBe('SELECT 922;');
    startup.resolve();
    await saved(page);
    await page.reload();
    await expect(editor).toHaveValue('SELECT 922;');
  } finally {
    startup.resolve();
    await page.request.delete('/api/projects/' + project.id, { data: {} });
  }
});

test('closing a project keeps other windows and files', async ({ page }) => {
  await page.route('**/api/projects', (route) =>
    route.fulfill({
      json: [{ id: 'p', name: 'Review', connectionIds: ['demo-sqlite'] }],
    }),
  );
  const editor = await open(page);
  const original = await editor.inputValue();
  await page.getByRole('tab', { name: 'Review' }).click();
  await editor.fill('SELECT 10;');
  await page.locator('.new-tab-button').click();
  await editor.fill('SELECT 20;');
  const files = (await index(page)).filter((d) => d.projectId === 'p');
  expect(files).toHaveLength(2);
  const close = page
    .locator('.project-tabs .level-tab')
    .filter({ hasText: 'Review' })
    .locator('.tab-close');
  await close.click();
  await page.keyboard.press('Escape');
  await expect(editor).toHaveValue('SELECT 20;');
  await close.click();
  await page.locator('.action-dialog .primary').click();
  await expect(editor).toHaveValue(original);
  await expect(close).toHaveCount(0);
  for (const [i, doc] of files.entries()) {
    const r = await page.request.get('/api/worksheet-files/' + doc.file);
    expect((await r.json()).sql).toBe('SELECT ' + (i + 1) + '0;');
  }
  await expect(
    page.locator('.worksheet-binding .worksheet-disconnect'),
  ).toBeVisible();
});

test('SQL download and clipboard use the same filtered result', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  const editor = await open(page);
  const format = page.locator('.export-format');
  const copy = page.locator('.copy-export');
  await format.selectOption('xlsx');
  await expect(copy).toBeDisabled();
  for (const kind of ['insert', 'merge', 'csv', 'json', 'xml']) {
    await format.selectOption(kind);
    await copy.click();
    await expect(copy).toHaveAttribute('title', 'Zkopírováno');
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text.length).toBeGreaterThan(30);
    if (kind === 'merge') expect(text).toContain('ON CONFLICT ("id")');
    if (kind === 'insert') {
      expect(text).toContain('INSERT INTO "customers"');
      const pending = page.waitForEvent('download');
      await page
        .getByRole('button', { name: 'Exportovat', exact: true })
        .click();
      const file = await pending;
      expect(file.suggestedFilename()).toMatch(/\.sql$/);
      expect(
        (await readFile(await file.path(), 'utf8')).replaceAll('\r', ''),
      ).toBe(text.replaceAll('\r', ''));
    }
  }
  await editor.fill('SELECT name FROM customers;');
  await editor.press('Control+Enter');
  await expect(page.locator('.data-grid thead th')).toHaveCount(2);
  await format.selectOption('merge');
  await expect(page.locator('.export-error')).toContainText('primárního klíče');
  await expect(copy).toBeDisabled();
});
test('fixed size settings, null visibility and full hex LOB', async ({
  page,
}) => {
  const original = await (await page.request.get('/api/settings')).json();
  const url = '/api/settings/grid';
  try {
    const editor = await open(page);
    await editor.fill("select null as n, x'00FFAABB' as bytes;");
    await editor.press('Control+Enter');
    const cells = page.locator('.data-grid tbody td');
    await expect(cells.nth(2)).toHaveText('00FFAABB');
    await cells.nth(2).dblclick();
    await expect(page.locator('.lob-dialog textarea')).toHaveValue('00FFAABB');
    await page.keyboard.press('Escape');
    await page
      .locator('.activity-bottom')
      .getByRole('button', { name: 'Nastavení', exact: true })
      .click();
    const settings = page.locator('.app-settings');
    const size = await settings.boundingBox();
    for (const name of ['Zobrazení', 'SQL editor', 'Tabulkové zobrazení']) {
      await settings.getByRole('button', { name, exact: true }).click();
      expect(await settings.boundingBox()).toEqual(size);
    }
    await settings.getByLabel('Zobrazovat NULL').uncheck();
    await settings.getByLabel('Zobrazovat náhled BLOB').uncheck();
    await settings.getByLabel('Formát DATE').selectOption('YYYY-MM-DD');
    await settings.screenshot({ path: 'test-results/grid-values.png' });
    await settings.getByRole('button', { name: 'Uložit změny' }).click();
    await expect(cells.nth(1)).toHaveText('');
    await expect(cells.nth(2)).toHaveText('...');
    await cells.nth(2).locator('button').click();
    await expect(page.locator('.lob-dialog textarea')).toHaveValue('00FFAABB');
  } finally {
    await page.request.put(url, { data: { value: original.grid } });
  }
});
