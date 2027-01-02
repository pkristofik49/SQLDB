import { test, expect } from './fixtures';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('add and remove a folder in File Explorer 2', async ({ page }) => {
  const path = mkdtempSync(join(tmpdir(), 'sqldb-location-'));
  const name = 'Skripty ' + Date.now();
  const file = join(path, 'manual.sql');
  const pane = page.getByRole('region', { name: 'File Explorer 2' });
  const button = page.locator('[data-item="locations"]');
  const add = 'Přidat umístění';
  const dialog = page.getByRole('dialog', { name: add });
  const remove = pane.getByRole('button', { name: 'Odebrat umístění ' + name });
  try {
    writeFileSync(file, 'select 42;');
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await button.click();
    await expect(pane.getByRole('treeitem', { name: 'SQLDB' })).toBeVisible();
    const tree = pane.getByRole('tree');
    await expect(tree.locator('.lucide-trash-2')).toHaveCount(0);
    await pane.getByRole('button', { name: add }).click();
    const label = dialog.getByLabel('Název umístění');
    await label.fill('sqldb');
    await dialog.getByLabel('Úplná cesta ke složce').fill(path);
    await dialog.getByRole('button', { name: 'Vybrat složku' }).click();
    const picker = page.locator('.directory-picker');
    await picker.getByRole('button', { name: 'Vybrat tuto složku' }).click();
    await dialog.getByRole('button', { name: add }).click();
    await expect(dialog.getByRole('alert')).toContainText('již existuje');
    await label.fill(name);
    await dialog.getByRole('button', { name: add }).click();
    const script = pane.getByRole('treeitem', { name: 'manual.sql' });
    await expect(script).toBeVisible();
    await expect(remove).toBeVisible();
    await pane.screenshot({ path: 'test-results/manual-locations.png' });
    await page.reload();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    if (!(await pane.isVisible())) await button.click();
    await expect(script).toBeVisible();
    await remove.click();
    await page.keyboard.press('Escape');
    await expect(script).toBeVisible();
    await remove.click();
    await page.locator('.action-dialog .primary').click();
    await expect(remove).toHaveCount(0);
    await expect(script).toHaveCount(0);
    expect(await readFile(file, 'utf8')).toBe('select 42;');
  } finally {
    const list = await (await page.request.get('/api/locations')).json();
    const item = list.find((entry) => entry.name === name);
    if (item) await page.request.delete('/api/locations/' + item.id);
    rmSync(path, { recursive: true, force: true });
  }
});

test('file menu opens, renames and confirms delete in File Explorer 2', async ({
  page,
}) => {
  const config = await (await page.request.get('/api/settings')).json();
  const root = mkdtempSync(join(tmpdir(), 'sqldb-menu-'));
  const set = (value) =>
    page.request.put('/api/settings/worksheetDirectory', { data: { value } });
  try {
    writeFileSync(join(root, 'first.sql'), 'select 1;');
    writeFileSync(join(root, 'taken.sql'), 'select 2;');
    expect((await set(root)).ok()).toBe(true);
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page.locator('[data-item="locations"]').click();
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    const menu = page.getByRole('menu');
    const actions = menu.getByRole('menuitem');
    const dialog = page.locator('.action-dialog');
    const tab = page.locator('.query-tab.active');
    const open = (name) => item(name).click({ button: 'right' });
    await open('first.sql');
    await expect(actions).toHaveText(['Otevřít', 'Smazat', 'Přejmenovat']);
    await expect(menu).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await item('first.sql').press('Shift+F10');
    await expect(actions.first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tab).toHaveText('first');
    await page.locator('.code-input').fill('select 99;');
    await open('first.sql');
    await actions.last().click();
    const input = dialog.getByRole('textbox');
    await expect(input).toHaveValue('first');
    await input.fill('taken');
    await input.press('Enter');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await input.fill('report');
    await input.press('Enter');
    await expect(tab).toHaveText('report');
    await expect(item('report.sql').locator('.live-dot')).toBeVisible();
    await expect(item('first.sql')).toHaveCount(0);
    const file = join(root, 'report.sql');
    expect(await readFile(file, 'utf8')).toBe('select 99;');
    await open('report.sql');
    await actions.nth(1).click();
    await expect(dialog).toContainText('report.sql');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await readFile(file, 'utf8')).toBe('select 99;');
    await open('report.sql');
    await actions.nth(1).click();
    await dialog.locator('.primary').click();
    await expect(item('report.sql')).toHaveCount(0);
    await expect(
      page.locator('.query-tab').filter({ hasText: 'report' }),
    ).toHaveCount(0);
    await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(root, 'taken.sql'), 'utf8')).toBe('select 2;');
  } finally {
    await set(config.worksheetDirectory);
    rmSync(root, { recursive: true, force: true });
  }
});

test('English file menu manages a closed project file', async ({ page }) => {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-closed-menu-'));
  const name = 'Menu ' + Date.now();
  let id;
  try {
    writeFileSync(join(directory, 'notes.txt'), 'notes');
    const response = await page.request.post('/api/projects', {
      data: { name, directory },
    });
    id = (await response.json()).id;
    await page.goto('/');
    await page.locator('.language-control select').selectOption('en');
    await page.locator('[data-item="files"]').click();
    const pane = page.locator('.project-files');
    await pane.locator('select').selectOption(id);
    const item = (name) => pane.getByRole('treeitem', { name, exact: true });
    const menu = page.getByRole('menu');
    const actions = menu.getByRole('menuitem');
    const dialog = page.locator('.action-dialog');
    await item('notes.txt').click({ button: 'right' });
    await expect(actions).toHaveText(['Open', 'Delete', 'Rename']);
    await menu.screenshot({ path: 'test-results/file-menu.png' });
    await page.keyboard.press('ArrowUp');
    await expect(actions.last()).toBeFocused();
    await page.keyboard.press('Enter');
    await dialog.locator('input').fill('Review notes');
    await dialog.locator('.primary').click();
    await item('Review notes.txt').click({ button: 'right' });
    await actions.nth(1).click();
    await dialog.locator('.primary').click();
    await expect(item('Review notes.txt')).toHaveCount(0);
    await expect(page.locator('.query-tab')).toHaveCount(1);
  } finally {
    if (id) await page.request.delete('/api/projects/' + id, { data: {} });
    rmSync(directory, { recursive: true, force: true });
  }
});

test('File Explorer 2 browses the SQL folder without a project', async ({
  page,
}) => {
  const config = await (await page.request.get('/api/settings')).json();
  const root = mkdtempSync(join(tmpdir(), 'sqldb-location-'));
  const longName = 'a-long-file-name-that-exceeds-the-sidebar-width.txt';
  const set = (value) =>
    page.request.put('/api/settings/worksheetDirectory', { data: { value } });
  try {
    mkdirSync(join(root, 'scripts'));
    writeFileSync(join(root, 'scripts', 'example.sql'), 'select 42;');
    writeFileSync(join(root, longName), 'notes');
    writeFileSync(join(root, 'example.sql'), 'select 0;');
    expect((await set(root)).ok()).toBe(true);
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const button = page.locator('[data-item="locations"]');
    await expect(button).toHaveAccessibleName(/File Explorer 2/);
    await button.click();
    const pane = page.getByRole('region', { name: 'File Explorer 2' });
    const item = (name) => pane.getByRole('treeitem', { name, exact: true });
    await expect(item('SQLDB')).toHaveAttribute('title', root);
    await expect(item('Demo_·_E-shop')).toBeVisible();
    await expect(pane.getByRole('treeitem').nth(2)).toHaveText('scripts');
    await item('scripts').press('ArrowRight');
    const other = pane.locator('[title="example.sql"]');
    const script = pane.locator('[title="scripts/example.sql"]');
    await expect(script).toBeVisible();
    await item('scripts').press('ArrowRight');
    await expect(script).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('select 42;');
    await page.keyboard.press('Escape');
    const editor = page.locator('.code-input');
    await expect(script.locator('.live-dot')).toHaveCount(0);
    await script.dblclick();
    await expect(script.locator('.live-dot')).toBeVisible();
    await expect(script).toHaveAccessibleDescription('Otevřeno v SQL editoru');
    await expect(other.locator('.live-dot')).toHaveCount(0);
    await expect(editor).toHaveValue('select 42;');
    await expect(editor).toBeFocused();
    await expect(page.locator('.query-tab.active')).toHaveText('example');
    await editor.fill('select 123;');
    await script.dblclick();
    await expect(editor).toHaveValue('select 123;');
    await expect(page.locator('.query-tab')).toHaveCount(1);
    const file = join(root, 'scripts', 'example.sql');
    await expect.poll(() => readFile(file, 'utf8')).toBe('select 123;');
    await page.locator('.worksheet-binding select').selectOption('demo-sqlite');
    await expect(page.locator('.worksheet-binding select')).toHaveCount(0);
    await editor.fill('select 124;');
    await expect.poll(() => readFile(file, 'utf8')).toBe('select 124;');
    await item(longName).dblclick();
    await expect(editor).toHaveValue('notes');
    await expect(editor).not.toBeEditable();
    await expect(script.locator('.live-dot')).toBeVisible();
    await expect(item(longName).locator('.live-dot')).toBeVisible();
    await script.dblclick();
    await expect(editor).toHaveValue('select 124;');
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    await pane.locator('.pane-maximize').click();
    const tree = pane.locator('.file-tree');
    const right = await tree.evaluate(
      (el) => el.getBoundingClientRect().left + el.clientWidth,
    );
    for (const row of [script, item(longName)]) {
      const dot = await row.locator('.live-dot').boundingBox();
      const label = await row.locator('span').boundingBox();
      expect(dot.x).toBeGreaterThan(label.x + label.width);
      expect(right - dot.x - dot.width).toBeCloseTo(10, 0);
    }
    await pane.screenshot({ path: 'test-results/locations.png' });
    await pane.getByTitle('Sbalit všechny složky souborů').click();
    await expect(item('scripts')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.query-tab.active')).toHaveText('example');
    await expect(editor).toHaveValue('select 124;');
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    await expect(item(longName).locator('.live-dot')).toBeVisible();
    await item('scripts').click();
    await expect(script.locator('.live-dot')).toBeVisible();
    await page.locator('.query-tab.active .tab-close').click();
    await page.locator('.action-dialog .primary').click();
    await expect(script.locator('.live-dot')).toHaveCount(0);
    await expect(item(longName).locator('.live-dot')).toBeVisible();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await set(config.worksheetDirectory);
    rmSync(root, { recursive: true, force: true });
  }
});

test('browse project and Git roots, navigate and preview files', async ({
  page,
}) => {
  const root = mkdtempSync(join(tmpdir(), 'sqldb-tree-'));
  const directory = join(root, 'Local');
  const gitDirectory = join(root, 'SQLDB');
  const name = 'Files ' + Date.now();
  let id;
  try {
    mkdirSync(directory);
    mkdirSync(gitDirectory);
    for (const dir of [
      '.tools',
      '.vscode',
      'client',
      'data',
      'demo',
      'dist',
      'server',
      'tests',
    ])
      mkdirSync(join(gitDirectory, dir));
    for (const file of [
      'app.js',
      'orders.sql',
      'db.json',
      'schema.xml',
      'views.sql',
    ])
      writeFileSync(join(gitDirectory, 'server', file), 'select 42;');
    writeFileSync(join(directory, 'test.sql'), 'select 0;');
    writeFileSync(join(gitDirectory, 'README.md'), 'Demo');
    const response = await page.request.post('/api/projects', {
      data: { name, directory, gitDirectory },
    });
    expect(response.ok()).toBe(true);
    id = (await response.json()).id;
    const button = (name) => page.getByRole('button', { name, exact: true });
    const item = (name) => page.getByRole('treeitem', { name, exact: true });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const expand = button('Rozbalit projekty');
    if (await expand.isVisible()) await expand.click();
    page.setDefaultTimeout(5000);
    await button('Procházet soubory projektu ' + name).click();
    await expect(item('test.sql')).toBeVisible();
    const split = page.getByRole('separator', {
      name: 'Poměr průzkumníku souborů a projektů',
    });
    const before = Number(await split.getAttribute('aria-valuenow'));
    await split.press('ArrowUp');
    await expect(split).toHaveAttribute('aria-valuenow', String(before - 10));
    await expect(item('orders.sql')).toHaveCount(0);
    await item('server').click();
    await item('orders.sql').click();
    await expect(item('orders.sql')).toHaveAttribute('aria-selected', 'true');
    await page
      .locator('.sidebar')
      .screenshot({ path: 'test-results/files.png' });
    await page.keyboard.press('ArrowLeft');
    await expect(item('server')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(item('app.js')).toBeFocused();
    await item('orders.sql').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Otevřít' }).click();
    const editor = page.locator('.code-input');
    await expect(editor).toHaveValue('select 42;');
    await expect(page.locator('.query-tab.active')).toHaveText('orders');
    await expect(page.locator('.project-tabs [aria-selected=true]')).toHaveText(
      name,
    );
    await editor.fill('select 777;');
    const file = join(gitDirectory, 'server', 'orders.sql');
    await expect.poll(() => readFile(file, 'utf8')).toBe('select 777;');
    await item('test.sql').dblclick();
    await expect(editor).toHaveValue('select 0;');
    await item('orders.sql').dblclick();
    await expect(page.locator('.query-tab')).toHaveCount(2);
    await expect(editor).toHaveValue('select 777;');
    writeFileSync(join(gitDirectory, 'server', 'added.sql'), 'select 2;');
    await button('Obnovit soubory').click();
    await expect(item('added.sql')).toBeVisible();
    await expect(item('orders.sql').locator('.live-dot')).toBeVisible();
    await expect(item('test.sql').locator('.live-dot')).toBeVisible();
    await expect(item('added.sql').locator('.live-dot')).toHaveCount(0);
    await expect(item('orders.sql')).toHaveAttribute('aria-selected', 'true');
    await button('Sbalit všechny složky souborů').click();
    await expect(item('server')).toHaveCount(0);
    await button('Obnovit soubory').click();
    await expect(item('server')).toBeVisible();
    const files = page.locator('[data-item="files"]');
    await expect(files).toHaveAttribute('aria-pressed', 'true');
    await expect(button(name)).toBeVisible();
    await files.click();
    await expect(item('server')).toHaveCount(0);
    await expect(button(name)).toBeVisible();
    await files.click();
    await expect(item('server')).toBeVisible();
    await page.reload();
    await expect(page.locator('.project-tabs [aria-selected=true]')).toHaveText(
      name,
    );
    await expect(editor).toHaveValue('select 777;');
  } finally {
    if (id) await page.request.delete('/api/projects/' + id, { data: {} });
    rmSync(root, { recursive: true, force: true });
  }
});
