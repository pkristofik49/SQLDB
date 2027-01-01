import { test, expect } from './fixtures';

test('disable SQLite only after confirmation and enable again', async ({
  page,
}) => {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const settings = page.locator('.app-settings');
  const sqlite = settings.getByRole('switch', { name: 'SQLite' });
  const open = async () => {
    await page
      .locator('.activity-bottom')
      .getByRole('button', {
        name: 'Nastavení',
        exact: true,
      })
      .click();
    await button('Podporované databáze').click();
  };
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const other = await page.context().newPage();
    await other.goto('/');
    await expect(other.getByText('Dotaz dokončen')).toBeVisible();
    await open();
    await expect(sqlite).toBeChecked();
    await sqlite.click();
    await button('Uložit změny').click();
    await expect(page.locator('#action-message')).toContainText('SQLite');
    await page.locator('.action-dialog').getByText('Zrušit').click();
    await expect(settings).toBeVisible();
    await button('Uložit změny').click();
    await button('Odpojit a vypnout').click();
    await expect(settings).toBeHidden();
    const toggle = (tab) =>
      tab.locator('.database-connect[title*="vypnutá"]').first();
    await expect(toggle(page)).toBeDisabled();
    await expect(toggle(other)).toBeDisabled();
    await other.close();
    const options = page.locator('.database-engine select option');
    await button('Nová databáze').click();
    await expect(options).toHaveText(['PostgreSQL', 'Oracle']);
    await button('Zrušit').click();
    await page.reload();
    await open();
    await expect(sqlite).not.toBeChecked();
    await sqlite.click();
    await button('Uložit změny').click();
    await expect(settings).toBeHidden();
    await button('Nová databáze').click();
    await expect(options).toHaveText(['PostgreSQL', 'Oracle', 'SQLite']);
    await button('Zrušit').click();
    await page.reload();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  } finally {
    await page.request.put('/api/settings/disabledEngines', {
      data: { value: [] },
    });
  }
});
