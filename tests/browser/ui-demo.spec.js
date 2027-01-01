import { test, expect } from './fixtures';
import { readdirSync } from 'node:fs';
import { scenes } from '../../demo/scenes.js';

test('UI demo covers every component in isolated previews', async ({
  page,
}) => {
  test.setTimeout(100000);
  const names = new Set(scenes.flatMap((s) => s.parts));
  for (const name of readdirSync('client', { recursive: true })) {
    const filename = name.split(/[\\/]/).at(-1);
    if (name.endsWith('.vue') && filename !== 'App.vue')
      expect.soft(names.has(filename.slice(0, -4)), name).toBe(true);
  }
  const errors = [];
  page.on('pageerror', (error) =>
    errors.push(page.url() + ': ' + error.message),
  );
  await page.route('**/api/**', (route) => {
    errors.push(route.request().url());
    return route.abort();
  });
  await page.goto('/demo');
  await expect(page.locator('.samples')).toBeVisible();
  await page.screenshot({ path: 'test-results/demo.png' });
  const views = {
    database: '.connection-settings[data-engine="oracle"]',
    postgres: '.connection-settings[data-engine="postgres"] .host-row',
    sqlite: '.connection-settings[data-engine="sqlite"] .alias-row',
    editor: '.editor-body',
    results: '.result-table',
    output: '.dbms-output',
    structure: '.object-structure',
    ddl: '.definition-view',
    files: '.file-tree',
    sessions: '.session-grid',
    plan: '.session-plan',
    tests: '.ut-panel',
    compare: '.comparison',
    network: '.network-page',
    history: '.history-page',
    grid: '.grid-settings',
    colors: '.theme-settings',
    tree: '.database-group',
    explorer: '.schema-refresh',
  };
  for (const { id, group } of scenes) {
    if (group[1] === 'Interface') continue;
    await page.goto('/demo?preview=' + id);
    await expect
      .soft(page.locator('html'), id)
      .toHaveAttribute('data-scene', id);
    await expect
      .soft(page.locator(views[id] ?? 'dialog[open]').first(), id)
      .toBeVisible();
    await expect.soft(page.locator('.global-error'), id).toHaveCount(0);
    if (['editor', 'projects', 'tests', 'activity', 'sessions'].includes(id))
      await page.screenshot({ path: 'test-results/demo-' + id + '.png' });
  }
  expect(errors).toEqual([]);
});

test('catalog controls, simulated calls, themes and reset', async ({
  page,
}) => {
  test.setTimeout(50000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/api/')) errors.push(req.url());
  });
  await page.addInitScript(() => {
    window.originalStorage = window.localStorage;
  });
  await page.goto('/demo/');
  const savedTheme = () =>
    page.evaluate(() => window.originalStorage.getItem('sqldb-theme-id'));
  const before = await savedTheme();
  await page.getByLabel('Motiv', { exact: true }).selectOption('lightBlue');
  expect(await savedTheme()).toBe(before);
  await page.getByRole('searchbox').fill('DataGrid.vue');
  await page.locator('a[href="#results"]').click();
  const preview = page.frameLocator('iframe');
  await expect(preview.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(preview.locator('.result-table')).toBeVisible();
  await page.getByLabel('Stav', { exact: true }).selectOption('error');
  await expect(preview.getByText(/ORA-01013/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(preview.locator('.result-table')).toBeVisible();
  await page.locator('aside input').clear();
  await page.locator('a[href="#dialogs"]').click();
  await page.locator('.samples button').first().click();
  await expect(page.locator('.action-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('a[href="#icons"]').click();
  await expect(page.locator('.icons button').nth(60)).toBeVisible();
  await page.locator('a[href="#tests"]').click();
  await preview.locator('.ut-tools .primary').first().click();
  await expect(preview.locator('.ut-report')).toBeVisible();
  await page.locator('a[href="#compare"]').click();
  await preview
    .locator('.compare-actions .primary')
    .first()
    .click({ timeout: 5000 });
  await expect(preview.locator('.comparison tbody tr').first()).toBeVisible();
  await page.locator('a[href="#settings"]').click();
  await preview.locator('.app-settings nav button').last().click();
  await expect(preview.locator('.parameters')).toBeVisible();
  expect(errors).toEqual([]);
});
