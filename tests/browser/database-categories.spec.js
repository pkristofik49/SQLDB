import { test, expect } from './fixtures';

test('manage categories and assign a database environment', async ({
  page,
}) => {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const modal = page.getByRole('dialog');
  const field = modal.getByLabel('Název kategorie');
  const select = modal.getByRole('combobox', { name: 'Kategorie databáze' });
  const name = 'Category ' + Date.now();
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
  let database, category;
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await open();
    await field.fill('QA');
    const added = page.waitForResponse((r) =>
      r.url().endsWith('/database-categories'),
    );
    await button('Přidat kategorii').click();
    category = (await (await added).json()).at(-1);
    await button('Přejmenovat kategorii QA').click();
    await field.fill('STAGE');
    await button('Uložit změny').click();
    await expect(button('Smazat kategorii STAGE')).toBeEnabled();
    await modal.screenshot({ path: 'test-results/categories.png' });
    await page.keyboard.press('Escape');
    await button('Nová databáze').click();
    await expect(select.locator('option')).toHaveText([
      'Bez kategorie',
      'DEV',
      'ACC',
      'PROD',
      'STAGE',
    ]);
    await select.selectOption({ label: 'STAGE' });
    await modal.getByLabel('Název databáze', { exact: true }).fill(name);
    await modal.getByLabel('Databáze', { exact: true }).fill('example');
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/databases') && r.status() === 201,
    );
    await button('Uložit databázi').click();
    database = (await (await saved).json()).database;
    expect(database.categoryId).toBe(category.id);
    await expect(modal).not.toBeVisible();
    await page.reload();
    await button('Upravit databázi ' + name).click();
    await expect(select).toHaveValue(category.id);
    await select.selectOption({ label: 'PROD' });
    await button('Uložit databázi').click();
    await expect(modal).not.toBeVisible();
    await open();
    page.once('dialog', (d) => d.accept());
    await button('Smazat kategorii STAGE').click();
    await expect(button('Smazat kategorii STAGE')).toHaveCount(0);
    category = null;
  } finally {
    if (database)
      await page.request.delete('/api/databases/' + database.id, { data: {} });
    if (category)
      await page.request.delete(
        '/api/settings/database-categories/' + category.id,
        { data: {} },
      );
  }
});
