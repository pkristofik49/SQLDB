import { test, expect } from './fixtures';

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
      .getByRole('button', { name: 'New connection', exact: true })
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
    await page.getByRole('button', { name: 'Dark mode', exact: true }).click();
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
