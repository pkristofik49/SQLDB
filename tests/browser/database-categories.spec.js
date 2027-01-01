import { test, expect } from './fixtures';

test('manage categories and assign a database environment', async ({
  page,
}) => {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const modal = page.getByRole('dialog');
  const field = modal.getByLabel('Název kategorie');
  const select = modal.getByRole('combobox', { name: 'Kategorie databáze' });
  const name = 'Category ' + Date.now();
  const templatePath = '/api/settings/databaseLabel';
  const original = (await (await page.request.get('/api/settings')).json())
    .databaseLabel;
  const open = async () => {
    await page
      .locator('.activity-bottom')
      .getByRole('button', {
        name: 'Nastavení',
        exact: true,
      })
      .click();
    await button('Kategorie databází').click();
  };
  let database, category, location;
  const locations = modal.getByLabel('Lokace databáze', { exact: true });
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await open();
    await field.fill('QA');
    await button('Přidat kategorii').click();
    await button('Přejmenovat kategorii QA').click();
    await field.fill('STAGE');
    await button('Přejmenovat').click();
    await expect(button('Smazat kategorii STAGE')).toBeEnabled();
    await modal.screenshot({ path: 'test-results/categories.png' });
    await button('Lokace databází').click();
    await expect(button('Přejmenovat lokaci LOCAL')).toBeVisible();
    const locationName = modal.getByLabel('Název lokace');
    await locationName.fill('Praha');
    await button('Přidat lokaci').click();
    await button('Přejmenovat lokaci Praha').click();
    await locationName.fill('Brno');
    await locationName.press('Enter');
    await expect(button('Smazat lokaci Brno')).toBeEnabled();
    await modal.screenshot({ path: 'test-results/locations.png' });
    const savedSettings = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/settings') && r.request().method() === 'PUT',
    );
    await button('Uložit změny').click();
    const { settings } = await (await savedSettings).json();
    category = settings.databaseCategories.find((i) => i.name === 'STAGE');
    location = settings.databaseLocations.find((i) => i.name === 'Brno');
    await button('Nová databáze').click();
    await expect(select.locator('option')).toHaveText([
      'Bez kategorie',
      'DEV',
      'ACC',
      'PROD',
      'STAGE',
    ]);
    await select.selectOption({ label: 'STAGE' });
    await expect(locations.locator('option')).toHaveText([
      'Bez lokace',
      'LOCAL',
      'Brno',
    ]);
    await locations.selectOption({ label: 'Brno' });
    await modal.screenshot({ path: 'test-results/db-location.png' });
    await modal.getByLabel('Název databáze', { exact: true }).fill(name);
    await modal.getByLabel('Databáze', { exact: true }).fill('example');
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/databases') && r.status() === 201,
    );
    await button('Uložit databázi').click();
    database = (await (await saved).json()).database;
    expect(database.categoryId).toBe(category.id);
    expect(database.locationId).toBe(location.id);
    await expect(modal).not.toBeVisible();
    const row = page.locator(
      `[data-database-id="${database.id}"] .database-group-toggle strong`,
    );
    const categoryToggle = button('Zobrazovat kategorii databáze');
    const locationToggle = button('Zobrazovat lokaci databáze');
    await expect(row).toHaveText(`(STAGE) ${name} (Brno)`);
    await categoryToggle.click();
    await expect(row).toHaveText(`${name} (Brno)`);
    await locationToggle.click();
    await expect(row).toHaveText(name);
    await page.request.post(`/api/databases/${database.id}/users`, {
      data: { username: 'reader' },
    });
    await page.reload();
    await expect(row).toHaveText(name);
    await categoryToggle.click();
    await expect(row).toHaveText(`(STAGE) ${name}`);
    await locationToggle.click();
    await button('Zobrazit seznam připojení').click();
    const account = page.locator(
      `[data-database-id="${database.id}"] .connection-label`,
    );
    await expect(account).toHaveText(`(STAGE) ${name} (Brno) · reader`);
    await categoryToggle.click();
    await expect(account).toHaveText(`${name} (Brno) · reader`);
    await categoryToggle.click();
    await button('Zobrazit strom připojení').click();
    await open();
    await modal.getByRole('button', { name: 'Připojení', exact: true }).click();
    const input = modal.getByLabel('Šablona názvu databáze');
    await input.fill('DATABASE_LOCATION / ');
    await expect(button('Uložit změny')).toBeDisabled();
    await button('DATABASE_NAME').click();
    await expect(modal.locator('output')).toHaveText('LOCAL / Orders');
    await modal.screenshot({ path: 'test-results/label-template.png' });
    await button('Uložit změny').click();
    await expect(row).toHaveText('Brno / ' + name);
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(row).toHaveText('Brno / ' + name);
    await row.scrollIntoViewIfNeeded();
    await page.locator('.connections-pane').screenshot({
      path: 'test-results/connection-fields.png',
    });
    await button('Upravit databázi ' + name).click();
    await expect(select).toHaveValue(category.id);
    await expect(locations).toHaveValue(location.id);
    await locations.selectOption({ label: 'LOCAL' });
    await select.selectOption({ label: 'PROD' });
    await button('Uložit databázi').click();
    await expect(modal).not.toBeVisible();
    await open();
    await button('Smazat kategorii STAGE').click();
    await page.locator('.action-dialog .primary').click();
    await expect(button('Smazat kategorii STAGE')).toHaveCount(0);
    await button('Lokace databází').click();
    await button('Smazat lokaci Brno').click();
    await page.locator('.action-dialog .primary').click();
    await expect(button('Smazat lokaci Brno')).toHaveCount(0);
    await button('Uložit změny').click();
    await expect(modal).not.toBeVisible();
    category = null;
    location = null;
  } finally {
    await page.request.put(templatePath, { data: { value: original } });
    if (database)
      await page.request.delete('/api/databases/' + database.id, { data: {} });
    if (location)
      await page.request.delete(
        '/api/settings/database-locations/' + location.id,
        { data: {} },
      );
    if (category)
      await page.request.delete(
        '/api/settings/database-categories/' + category.id,
        { data: {} },
      );
  }
});
