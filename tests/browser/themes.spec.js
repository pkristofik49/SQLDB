import { test, expect } from './fixtures';

async function open(page) {
  await page
    .locator('.activity-bottom')
    .getByRole('button', { name: 'Nastavení', exact: true })
    .click();
  const dialog = page.locator('.app-settings');
  await dialog.getByRole('button', { name: 'Zobrazení', exact: true }).click();
  return dialog;
}

test('theme menus show a distinct swatch before each preset', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.result-table tbody tr').first()).toBeVisible();
  async function check(menu, name) {
    await menu.click();
    const options = menu.locator('option').first();
    await expect(options).toBeInViewport({ ratio: 1 });
    const swatches = await menu.locator('option').evaluateAll((items) => {
      const ctx = document.createElement('canvas').getContext('2d');
      return items.slice(0, 6).map((item) => {
        const color = getComputedStyle(item, '::before').backgroundColor;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return { color, brightness: 0.213 * r + 0.715 * g + 0.072 * b };
      });
    });
    expect(new Set(swatches.map((s) => s.color)).size).toBe(6);
    for (let i = 0; i < 6; i += 2) {
      const delta = swatches[i + 1].brightness - swatches[i].brightness;
      expect(delta).toBeGreaterThan(70);
    }
    await page.screenshot({ path: 'test-results/menu-' + name + '.png' });
    await page.keyboard.press('Escape');
  }
  await check(page.locator('.theme-picker select'), 'top');
  await page.locator('.theme-picker select').selectOption('light');
  await page.setViewportSize({ width: 390, height: 844 });
  await check(page.locator('.theme-picker select'), 'mobile');
  await page.setViewportSize({ width: 1280, height: 720 });
  const dialog = await open(page);
  await check(dialog.getByLabel('Upravovaný motiv'), 'settings');
});

test('six built-in themes keep their mode and independent SQL palette', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.result-table tbody tr').first()).toBeVisible();
  const picker = page.locator('.theme-picker select');
  const syntax = page.locator('.syntax-control select');
  await syntax.selectOption('navigator');
  await page.locator('.language-control select').selectOption('en');
  const accents = new Set();
  for (const color of ['green', 'blue', 'plum']) {
    for (const mode of ['Dark', 'Light']) {
      await picker.selectOption({ label: mode + ' ' + color + ' theme' });
      await expect(page.locator('html')).toHaveAttribute(
        'data-theme',
        mode.toLowerCase(),
      );
      await expect(syntax).toHaveValue('navigator');
      accents.add(
        await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue(
            '--theme-accent-a4e7bd',
          ),
        ),
      );
      await page.screenshot({ path: 'test-results/' + mode + color + '.png' });
    }
  }
  expect(accents.size).toBe(6);
  await page.reload();
  await expect(picker).toHaveValue('lightPlum');
  await expect(syntax).toHaveValue('navigator');
});

test('custom theme, syntax, fonts, reload, rename and delete', async ({
  page,
}) => {
  const name = 'Ocean ' + Date.now();
  const picker = page.getByRole('combobox', { name: 'Motiv rozhraní' });
  const root = page.locator('html');
  const code = page.locator('.code-input');
  const editor = page.locator('.editor-body');
  const group = page.getByLabel('Skupina vlastností');
  const save = page.getByRole('button', { name: 'Uložit a použít' });
  let id;
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await code.fill('SELECT 1;\nSELECT 2;');
    await picker.selectOption('light');
    const dialog = await open(page);
    await dialog.getByRole('button', { name: 'Nová varianta' }).click();
    await dialog.getByLabel('Název motivu').fill(name);
    await dialog.getByLabel('Základ motivu').selectOption('dark');
    await dialog.locator('#field-theme-accent-a4e7bd').fill('#5cccff');
    await expect(dialog.getByLabel('Upravovaný motiv')).toHaveCSS(
      '--swatch-accent',
      '#5cccff',
    );
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await dialog.screenshot({ path: 'test-results/theme-dark.png' });
    await group.selectOption('typography');
    await dialog.locator('#field-uiStyle').selectOption('boldItalic');
    await dialog.locator('#field-codeStyle').selectOption('bold');
    await expect(code).toHaveCSS('font-weight', '700');
    await expect(code).toHaveCSS('font-style', 'normal');
    await dialog.locator('#field-codeStyle').selectOption('italic');
    const tree = dialog.locator('.sample-tree span');
    await expect(tree).toHaveCSS('font-weight', '700');
    await expect(tree).toHaveCSS('font-style', 'italic');
    await expect(page.locator('.data-grid .result-table')).toHaveCSS(
      'font-style',
      'normal',
    );
    const keyword = page.locator('.code-highlight .syntax-keyword').first();
    await expect(keyword).toHaveCSS('font-weight', '700');
    await expect(keyword).toHaveCSS('font-style', 'italic');
    await expect(code).toHaveCSS('font-weight', '400');
    await expect(code).toHaveCSS('font-style', 'italic');
    await dialog.locator('#field-codeSize').selectOption('18');
    await dialog.locator('#field-lineHeight').selectOption('1.8');
    await dialog.screenshot({ path: 'test-results/theme-fonts.png' });
    await expect(code).toHaveCSS('font-size', '18px');
    await expect(code).toHaveCSS('line-height', '32.4px');
    await expect(page.locator('.editor-gutter')).toHaveCSS(
      'line-height',
      '32.4px',
    );
    await dialog.getByRole('searchbox').fill('klíčová');
    await expect(dialog.locator('#field-sql-keyword')).toHaveCount(0);
    await dialog.getByRole('searchbox').fill('Pozadí editoru');
    await dialog.locator('#field-sql-editor-background').fill('invalid');
    await expect(save).toBeDisabled();
    await dialog.locator('#field-sql-editor-background').fill('#010203');
    await expect(editor).toHaveCSS('background-color', 'rgb(1, 2, 3)');
    await save.click();
    await expect(dialog.getByRole('status')).toBeVisible();
    id = await picker.inputValue();
    expect(id).toMatch(/^\d+$/);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.evaluate(() => localStorage.removeItem('sqldb-theme-cache'));
    await page.reload();
    await expect(picker).toHaveValue(id);
    await expect(root).toHaveCSS('font-weight', '700');
    await expect(root).toHaveCSS('font-style', 'italic');
    await expect(page.locator('.run-button')).toHaveCSS('font-weight', '700');
    await expect(code).toHaveCSS('font-style', 'italic');
    await expect(page.locator('.code-highlight')).toHaveCSS(
      'font-style',
      'italic',
    );
    await expect(code).toHaveValue('SELECT 1;\nSELECT 2;');
    await expect(editor).toHaveCSS('background-color', 'rgb(1, 2, 3)');
    await picker.selectOption('light');
    await expect(code).toHaveCSS('font-size', '14px');
    await expect(code).toHaveCSS('font-style', 'normal');
    await expect(root).toHaveCSS('font-style', 'normal');
    await expect(root).toHaveCSS('font-weight', '400');
    await expect(root).toHaveAttribute('data-theme', 'light');
    await picker.selectOption({ label: name });
    await expect(code).toHaveCSS('font-size', '18px');
    const syntax = page.locator('.syntax-control select');
    await syntax.selectOption('navigator');
    await expect(editor).toHaveCSS('background-color', 'rgb(1, 2, 3)');
    await syntax.selectOption('dark');
    await expect(editor).toHaveCSS('background-color', 'rgb(1, 2, 3)');
    await open(page);
    await dialog.getByLabel('Název motivu').fill(name + ' 2');
    await save.click();
    await expect(picker.locator('option:checked')).toHaveText(name + ' 2');
    page.once('dialog', (d) => d.accept());
    await dialog.getByRole('button', { name: 'Smazat motiv' }).click();
    await expect(picker).toHaveValue('dark');
    await expect(picker.locator(`option[value="${id}"]`)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(code).toHaveCSS('font-size', '14px');
  } finally {
    if (id && /^\d+$/.test(id))
      await page.request.delete('/api/themes/' + id, { data: {} });
  }
});

test('light theme preview can be cancelled on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.result-table tbody tr').first()).toBeVisible();
  const dialog = await open(page);
  await dialog.getByLabel('Upravovaný motiv').selectOption('light');
  await dialog.locator('#field-theme-surface-101416').fill('#000088');
  await expect(page.locator('html')).toHaveCSS(
    'background-color',
    'rgb(0, 0, 136)',
  );
  await dialog.screenshot({ path: 'test-results/theme-mobile.png' });
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );
  await dialog.getByRole('button', { name: 'Zrušit' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('built-in themes can be customized and restored', async ({ page }) => {
  const list = await (await page.request.get('/api/themes')).json();
  const original = list.find((item) => item.id === 'dark');
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const dialog = await open(page);
    const field = dialog.locator('#field-theme-accent-a4e7bd');
    await field.fill('#123456');
    const save = dialog.getByRole('button', { name: 'Uložit a použít' });
    await save.click();
    await expect(dialog.getByRole('status')).toBeVisible();
    await page.reload();
    const button = page.locator('.run-button');
    await expect(button).toHaveCSS('background-color', 'rgb(18, 52, 86)');
    await open(page);
    await dialog
      .getByRole('button', { name: 'Obnovit výchozí', exact: true })
      .click();
    await expect(field).toHaveValue('#a4e7bd');
    await save.click();
    await expect(dialog.getByRole('status')).toBeVisible();
    await expect(button).toHaveCSS('background-color', 'rgb(164, 231, 189)');
  } finally {
    await page.request.put('/api/themes/dark', { data: original });
  }
});
