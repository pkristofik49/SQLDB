import { test, expect } from './fixtures';

test('destructive actions focus Cancel and fit narrow screens', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page.getByRole('button', { name: 'Network', exact: true }).click();
  const clear = page.getByRole('button', { name: 'Vymazat síťovou historii' });
  await clear.click();
  const dialog = page.getByRole('dialog', { name: 'Potvrzení' });
  const cancel = dialog.getByRole('button', { name: 'Zrušit' });
  await expect(cancel).toBeFocused();
  const remove = dialog.locator('.destructive');
  const left = await remove.boundingBox();
  const right = await cancel.boundingBox();
  expect(left.x + left.width).toBeLessThan(right.x);
  expect(left.y).toBeCloseTo(right.y, 0);
  await page.setViewportSize({ width: 360, height: 640 });
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(
    true,
  );
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.locator('.network-page button.row').first()).toBeAttached();
});

test('SQLDB validates the INSERT target and supports Escape', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const editor = page.getByRole('textbox', { name: 'SQL editor' });
  await editor.fill('SELECT 98765 AS amount;');
  await editor.press('Control+Enter');
  await expect(page.getByRole('cell', { name: '98765' })).toBeVisible();
  await page.locator('.export-format').selectOption('insert');
  const start = page.getByRole('button', { name: 'Exportovat', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Příkazy INSERT' });
  const field = dialog.getByLabel('Cílová tabulka');
  await start.click();
  await expect(field).toBeFocused();
  await field.press('Escape');
  await expect(dialog).toBeHidden();
  await start.click();
  await field.fill('table;');
  await field.press('Enter');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await field.fill('main.sales');
  const download = page.waitForEvent('download');
  await field.press('Enter');
  expect((await download).suggestedFilename()).toMatch(/\.sql$/);
  await expect(dialog).toBeHidden();
});
