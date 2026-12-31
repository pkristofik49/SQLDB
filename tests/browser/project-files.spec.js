import { test, expect } from './fixtures';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
      'data',
      'dist',
      'server',
      'src',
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
    await item('orders.sql').dblclick();
    await expect(page.getByRole('dialog')).toContainText('select 42;');
    await page.keyboard.press('Escape');
    writeFileSync(join(gitDirectory, 'server', 'added.sql'), 'select 2;');
    await button('Obnovit soubory').click();
    await expect(item('added.sql')).toBeVisible();
    await expect(item('orders.sql')).toHaveAttribute('aria-selected', 'true');
    await button('Sbalit všechny složky').click();
    await expect(item('server')).toHaveCount(0);
    await button('Obnovit soubory').click();
    await expect(item('server')).toBeVisible();
    await button('Zpět do databázového průzkumníku').click();
    await expect(button(name)).toBeVisible();
    await button('Průzkumník souborů').click();
    await expect(item('server')).toBeVisible();
  } finally {
    if (id) await page.request.delete('/api/projects/' + id, { data: {} });
    rmSync(root, { recursive: true, force: true });
  }
});
