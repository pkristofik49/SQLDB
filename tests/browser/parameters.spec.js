import { test, expect } from './fixtures';

test('advanced parameters support a running older server', async ({ page }) => {
  const saved = await (await page.request.get('/api/settings')).json();
  await page.route('**/api/settings?overview=1', (route) =>
    route.fulfill({ json: saved }),
  );
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page
    .locator('.activity-bottom')
    .getByRole('button', {
      name: 'Nastavení',
      exact: true,
    })
    .click();
  const dialog = page.locator('.app-settings');
  await dialog.getByRole('button', { name: 'Pokročilé' }).click();
  const port = dialog.locator('[data-key="PORT"]');
  await expect(port).toContainText('Místní server');
  await expect(port).toContainText('3011');
  await expect(dialog.locator('[data-key="SQLDB_DATA_DIR"]')).toContainText(
    'browser-tests',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.getByRole('searchbox').fill('systemTimeout');
  await expect(dialog.locator('.parameters tbody tr')).toHaveCount(1);
  await expect(dialog.getByRole('spinbutton')).toBeVisible();
  await dialog.getByRole('button', { name: 'Zrušit' }).click();
  await expect(dialog).toBeHidden();
});

test('advanced parameters share drafts and reset safely', async ({ page }) => {
  const path = '/api/settings';
  const read = async () => (await page.request.get(path)).json();
  const before = await read();
  const dialog = page.locator('.app-settings');
  const button = (name) => dialog.getByRole('button', { name, exact: true });
  const table = dialog.locator('.parameters');
  const search = table.getByRole('searchbox');
  const row = (key) => table.locator('[data-key="' + key + '"]');
  const advanced = button('Pokročilé');
  const open = async () => {
    await page
      .locator('.activity-bottom')
      .getByRole('button', {
        name: 'Nastavení',
        exact: true,
      })
      .click();
    await advanced.click();
    await expect(row('PORT')).toContainText('3011');
  };
  const n = before.systemBatchSize === 3456 ? 3457 : 3456;
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await open();
    await dialog.screenshot({ path: 'test-results/advanced.png' });
    await expect(row('limits.sessions')).toContainText('Pevně v kódu');
    await expect(row('limits.sessions').locator('input')).toHaveCount(0);
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (key) => {
        window.copiedKey = key;
      };
    });
    await row('systemTimeout').locator('.key').click();
    await expect(table.getByRole('status')).toContainText('systemTimeout');
    expect(await page.evaluate(() => window.copiedKey)).toBe('systemTimeout');
    await expect(row('SQLDB_DATA_DIR')).toContainText('browser-tests');
    await table.getByLabel('Vyžaduje restart').check();
    await expect(table.locator('tbody tr')).toHaveCount(2);
    await table.getByLabel('Vyžaduje restart').uncheck();
    await search.fill('systemovych dotazu');
    const batch = row('systemBatchSize');
    const field = batch.locator('input');
    await expect(field).toBeVisible();
    await field.fill('0');
    await expect(button('Uložit změny')).toBeDisabled();
    await field.fill(String(n));
    await expect(batch).toContainText('Neuloženo');
    await table.getByLabel('Pouze změněné').check();
    await expect(batch).toBeVisible();
    await button('Dotazy').click();
    await expect(dialog.getByRole('spinbutton').first()).toHaveValue(String(n));
    await advanced.click();
    await row('grid.paddingX').locator('input').fill('12');
    const size = row('themes.uiSize').locator('select');
    await size.selectOption((await size.inputValue()) === '18' ? '17' : '18');
    await expect(row('themes.uiSize')).toContainText('Neuloženo');
    await row('locale').locator('select').selectOption('en');
    await button('Zrušit').click();
    expect(await read()).toEqual(before);
    await open();
    await field.fill(String(n));
    await button('Uložit změny').click();
    await expect(dialog).toBeHidden();
    expect((await read()).systemBatchSize).toBe(n);
    await open();
    await expect(batch).toContainText('SQLite');
    await batch.locator('.icon-button').click();
    await expect(field).toHaveValue('2000');
    await button('Zrušit').click();
    expect((await read()).systemBatchSize).toBe(n);
  } finally {
    await page.request.put(path + '/systemBatchSize', {
      data: { value: before.systemBatchSize },
    });
  }
});
