import { test, expect } from './fixtures';

test('SQL Navigator palette follows the caret and survives reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1320, height: 1040 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const menu = page.getByRole('combobox', { name: 'Zvýraznění syntaxe SQL' });
  const input = page.locator('.code-input');
  const code = page.locator('.code-highlight');
  const sql = [
    '-- @(#) pkg_debug_1_h v5.08',
    'PROCEDURE REMOVE(num_log IN NUMBER) ;',
    'procedure ecrire (num_log IN NUMBER, p_msg in varchar2,',
    '                  p_val1 in varchar2 default null,',
    '                  p_val2 in varchar2 default null);',
    "  p_xx := 'asdasdas';",
    'END DEBUG;',
  ].join('\n');
  await input.fill(sql);
  await menu.selectOption({ label: 'SQL Navigator' });
  await input.press('Control+Home');
  await input.press('ArrowDown');
  await expect(code).toHaveCSS('background-position-y', '39px');
  await expect(page.locator('.editor-body')).toHaveCSS(
    'background-color',
    'rgb(255, 255, 255)',
  );
  const colors = {
    keyword: '0, 0, 255',
    function: '0, 0, 0',
    type: '160, 0, 160',
    operator: '255, 0, 0',
    comment: '0, 128, 0',
    string: '0, 128, 128',
  };
  for (const [kind, color] of Object.entries(colors))
    await expect(code.locator('.syntax-' + kind).first()).toHaveCSS(
      'color',
      'rgb(' + color + ')',
    );
  await page.locator('.editor-body').screenshot({
    path: 'test-results/navigator.png',
  });
  await page.locator('.theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-syntax',
    'navigator',
  );
  await page.reload();
  await expect(menu).toHaveValue('navigator');
  await expect(input).toHaveValue(sql);
  await input.fill(Array(50).fill('SELECT 1;').join('\n'));
  await input.press('Control+End');
  await expect(code).toHaveCSS('background-position-y', '1047px');
  await expect
    .poll(() => code.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  await page.locator('.editor-body').screenshot({
    path: 'test-results/navigator-scroll.png',
  });
  await menu.selectOption('auto');
  await expect(code).toHaveCSS('background-image', 'none');
});

test('SQL palette is independent of the app theme', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const menu = page.getByRole('combobox', { name: 'Zvýraznění syntaxe SQL' });
  const toggle = page.locator('.theme-toggle');
  const editor = page.locator('.code-input');
  const palette = () =>
    page.evaluate(() => {
      const style = (selector) =>
        getComputedStyle(document.querySelector(selector));
      return {
        keyword: style('.code-highlight .syntax-keyword').color,
        background: style('.editor-body').backgroundColor,
        text: style('.code-highlight').color,
        gutter: style('.line-numbers').color,
        caret: style('.code-input').caretColor,
      };
    });
  const sql = 'SELECT 17 AS example;';
  await editor.fill(sql);
  await expect(menu).toHaveValue('auto');
  const dark = await palette();
  await menu.selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const light = await palette();
  expect(light.keyword).not.toBe(dark.keyword);
  expect(light.background).not.toBe(dark.background);
  await toggle.click();
  expect(await palette()).toEqual(light);
  await menu.selectOption('dark');
  expect(await palette()).toEqual(dark);
  await expect(editor).toHaveValue(sql);
  await page.reload();
  await expect(menu).toHaveValue('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(editor).toHaveValue(sql);
  expect(await palette()).toEqual(dark);
  await page.getByRole('button', { name: 'customers', exact: true }).click();
  await expect(page.locator('.structure-table')).toBeVisible();
  await page.getByRole('button', { name: 'Definice', exact: true }).click();
  const definition = page.locator('.definition-view .syntax-keyword').first();
  await expect(definition).toHaveCSS('color', dark.keyword);
  await expect(
    page.locator('.query-activity-sql .syntax-keyword').first(),
  ).toHaveCSS('color', dark.keyword);
  await page.screenshot({ path: 'test-results/light-with-dark-sql.png' });
  await menu.selectOption('auto');
  await expect(definition).toHaveCSS('color', light.keyword);
  await toggle.click();
  await expect(definition).toHaveCSS('color', dark.keyword);
});

test('SQL token colors differ in both themes', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const sql = [
    'PROCEDURE REMOVE(num_log IN NUMBER) ;',
    'FUNCTION get_label(p_id IN NUMBER) RETURN VARCHAR2 IS',
    'BEGIN',
    "  RETURN UPPER('Log') || (p_id + 42); -- Example",
    'END;',
  ].join('\n');
  const editor = page.locator('.code-input');
  const code = page.locator('.code-highlight');
  await editor.fill(sql);
  await expect(code.locator('.syntax-function').first()).toHaveText('REMOVE');
  for (const theme of ['dark', 'light']) {
    if (theme === 'light') await page.locator('.theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.evaluate(() => document.fonts.ready);
    const palette = await code.evaluate((el) => {
      const colors = [getComputedStyle(el).color];
      for (const kind of [
        'keyword',
        'function',
        'type',
        'string',
        'number',
        'comment',
      ])
        colors.push(
          getComputedStyle(el.querySelector('.syntax-' + kind)).color,
        );
      return colors;
    });
    expect(new Set(palette).size).toBe(palette.length);
    await expect(editor).toHaveValue(sql);
    await expect(code).toHaveText(sql);
    await page.locator('.editor-body').screenshot({
      path: 'test-results/sql-colors-' + theme + '.png',
    });
  }
});

test(
  'language and theme switch instantly, persist ' +
    'and preserve SQL ' +
    'drafts',
  async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let connects = 0;
    page.on('request', (request) => {
      if (/\/connections\/[^/]+\/connect$/.test(request.url())) connects++;
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const original = await page
      .getByRole('textbox', { name: 'SQL editor', exact: true })
      .inputValue();
    const initialConnects = connects;
    await page
      .getByRole('combobox', { name: 'Jazyk', exact: true })
      .selectOption('en');
    await expect(page.getByRole('button', { name: /Run query/ })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Views 2', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: /Query 1/ })).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'Filter results', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'SQL editor', exact: true }),
    ).toHaveValue(original);
    await page.getByRole('button', { name: 'Light mode', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(connects).toBe(initialConnects);
    await page.locator('.toast-message').waitFor({ state: 'hidden' });
    await page.screenshot({
      path: 'test-results/light-english.png',
      fullPage: true,
    });
    await page
      .getByRole('button', { name: 'Quick connection', exact: true })
      .click();
    await expect(
      page.getByRole('textbox', { name: 'Connection name', exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: 'test-results/light-connection.png',
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'SQL editor', exact: true })
      .fill('-- Keep my draft\nSELECT 42;');
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('sqldb-tabs')))
      .toContain('Keep my draft');
    await page.reload();
    await expect(
      page.getByRole('textbox', { name: 'SQL editor', exact: true }),
    ).toHaveValue('-- Keep my draft\nSELECT 42;');
    await expect(
      page.getByRole('combobox', { name: 'Language', exact: true }),
    ).toHaveValue('en');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page).toHaveTitle('SQLDB — Database workspace');
    await page.getByRole('button', { name: 'Dark mode', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page
      .getByRole('combobox', { name: 'Language', exact: true })
      .selectOption('cs');
    await expect(
      page.getByRole('button', { name: /Spustit dotaz/ }),
    ).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'SQL editor', exact: true }),
    ).toHaveValue('-- Keep my draft\nSELECT 42;');
    expect(errors).toEqual([]);
  },
);

test(
  'application error text follows the language ' +
    'while driver details stay ' +
    'verbatim',
  async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('combobox', { name: 'Jazyk', exact: true })
      .selectOption('en');
    await page.route('**/api/sessions/*/query', (route) =>
      route.fulfill({
        status: 400,
        json: { error: 'Připojení vypršelo. Připojte se znovu.' },
      }),
    );
    await page
      .getByRole('textbox', { name: 'SQL editor', exact: true })
      .fill('SELECT 1;');
    await page.getByRole('button', { name: /Run query/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Query failed', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.query-error pre')).toHaveText(
      'The connection expired. Reconnect to continue.',
    );
    await page
      .getByRole('combobox', { name: 'Language', exact: true })
      .selectOption('cs');
    await expect(page.locator('.query-error pre')).toHaveText(
      'Připojení vypršelo. Připojte se znovu.',
    );
  },
);

test(
  'English light mode fits mobile and preferences ' +
    'remain available ' +
    'offline',
  async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await context.addInitScript(() => {
      localStorage.setItem('sqldb-locale', 'en');
      localStorage.setItem('sqldb-theme', 'light');
    });
    await page.goto('/');
    await expect(page.locator('.result-table tbody tr').first()).toBeVisible();
    await expect(
      page.getByRole('combobox', { name: 'Language', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: 'test-results/mobile-light-english.png',
      fullPage: true,
    });
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.offline-banner')).toContainText(
      'You are offline.',
    );
    const syntax = page.getByRole('combobox', {
      name: 'SQL syntax highlighting',
    });
    await expect(syntax).toBeInViewport();
    await syntax.selectOption('light');
    await page.getByRole('button', { name: 'Dark mode', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-syntax', 'light');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page
      .getByRole('combobox', { name: 'Language', exact: true })
      .selectOption('cs');
    await expect(page.locator('.offline-banner')).toContainText(
      'Jste offline.',
    );
    await context.setOffline(false);
  },
);
