import { test, expect } from './fixtures';

async function open(page) {
  await page
    .locator('.activity-bottom')
    .getByRole('button', { name: 'Nastavení', exact: true })
    .click();
  return page.locator('.app-settings');
}

test('SQL palette settings are separate from themes and persist', async ({
  page,
}) => {
  const name = 'Sky ' + Date.now();
  const select = page.locator('.syntax-control select');
  const app = page.locator('.theme-picker select');
  const code = page.locator('.code-highlight');
  const bg = page.locator('.editor-body');
  const keyword = code.locator('.syntax-keyword').first();
  let id;
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const dialog = await open(page);
    await dialog.getByRole('button', { name: 'SQL editor' }).click();
    await dialog.locator('.syntax-settings').click();
    const pick = dialog.getByLabel('Upravovaná paleta');
    await pick.selectOption('navigator');
    await expect(dialog.locator('#field-sql-editor-background')).toHaveCount(0);
    await expect(bg).toHaveCSS('background-color', 'rgb(17, 26, 21)');
    await expect(dialog.locator('.sample-source')).toBeVisible();
    await dialog.getByRole('button', { name: 'Nová varianta' }).click();
    await dialog.getByLabel('Název palety').fill(name);
    await dialog.locator('#field-sql-text').fill('#ffffff');
    await dialog.locator('#field-sql-keyword').fill('#ff99bb');
    await dialog
      .getByRole('button', { name: 'Klíčová slova · Kurzíva' })
      .click();
    const preview = dialog.locator('.sample .syntax-keyword').first();
    await expect(preview).toHaveCSS('font-style', 'italic');
    await expect(preview).toHaveCSS('color', 'rgb(255, 153, 187)');
    await expect(keyword).not.toHaveCSS('color', 'rgb(255, 153, 187)');
    await dialog.screenshot({ path: 'test-results/palette.png' });
    await dialog.getByRole('button', { name: 'Uložit změny' }).click();
    await expect(dialog).not.toBeVisible();
    id = await select.inputValue();
    expect(id).toMatch(/^\d+$/);
    await page.keyboard.press('Escape');
    await app.selectOption('light');
    await expect(code).toHaveCSS('color', 'rgb(0, 0, 0)');
    await expect(bg).toHaveCSS('background-color', 'rgb(251, 253, 251)');
    await page.evaluate(() => localStorage.removeItem('sqldb-syntax-cache'));
    await page.reload();
    await expect(select).toHaveValue(id);
    await expect(keyword).toHaveCSS('font-style', 'italic');
    await expect(code).toHaveCSS('color', 'rgb(0, 0, 0)');
    await app.selectOption('dark');
    await expect(code).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(keyword).toHaveCSS('color', 'rgb(255, 153, 187)');
    await open(page);
    await dialog.getByRole('button', { name: 'SQL editor' }).click();
    await dialog.locator('.syntax-settings').click();
    await expect(dialog.locator('#field-sql-text')).toHaveValue('#ffffff');
    await dialog.getByRole('button', { name: 'Smazat paletu' }).click();
    await page.locator('.action-dialog .primary').click();
    await dialog.getByRole('button', { name: 'Uložit změny' }).click();
    await expect(select).toHaveValue('navigator');
    id = null;
  } finally {
    if (id) await page.request.delete('/api/palettes/' + id, { data: {} });
  }
});

test('table settings adjust cells and survive reload', async ({ page }) => {
  const url = '/api/settings/grid';
  const original = await (await page.request.get('/api/settings')).json();
  const put = (value) => page.request.put(url, { data: { value } });
  try {
    await put(null);
    await page.goto('/');
    const cell = page.locator('.data-grid tbody td.numeric-cell').first();
    await expect(cell).toBeVisible();
    const dialog = await open(page);
    const show = () =>
      dialog.getByRole('button', { name: 'Tabulkové zobrazení' }).click();
    await show();
    await dialog.getByLabel('Vodorovné odsazení').fill('13');
    await dialog.getByLabel('Svislé odsazení').fill('0');
    await dialog.getByLabel('Velikost písma').fill('16');
    await dialog.getByLabel('Řez písma').selectOption('boldItalic');
    await expect(dialog.locator('.grid-sample td').first()).toHaveCSS(
      'font-weight',
      '700',
    );
    await dialog.getByLabel('Svislé čáry').uncheck();
    await dialog.getByLabel('Čísla ve výsledcích').check();
    await expect(dialog.locator('.grid-sample td').first()).toHaveCSS(
      'padding-top',
      '0px',
    );
    await dialog.screenshot({ path: 'test-results/table-settings.png' });
    const save = () =>
      dialog.getByRole('button', { name: 'Uložit změny' }).click();
    await save();
    await expect(dialog).toHaveCount(0);
    await expect(cell).toHaveCSS('padding-left', '13px');
    await page.reload();
    await expect(cell).toHaveCSS('padding-top', '0px');
    await expect(cell).toHaveCSS('font-size', '16px');
    await expect(cell).toHaveCSS('font-weight', '700');
    await expect(cell).toHaveCSS('font-style', 'italic');
    await expect(page.locator('.code-input')).toHaveCSS('font-style', 'normal');
    await expect(cell).toHaveCSS('border-right-width', '0px');
    await expect(cell).toHaveCSS('text-align', 'right');
    await page
      .getByRole('button', { name: 'customers', exact: true })
      .dblclick();
    const field = page.locator('.structure-table td').first();
    await expect(field).toHaveCSS('font-style', 'italic');
    await expect(field).toHaveCSS('padding-left', '13px');
    await open(page);
    await show();
    await dialog.getByRole('button', { name: 'Obnovit výchozí' }).click();
    await save();
    await expect(dialog).toHaveCount(0);
    expect((await (await page.request.get('/api/settings')).json()).grid).toBe(
      null,
    );
  } finally {
    await put(original.grid);
  }
});
