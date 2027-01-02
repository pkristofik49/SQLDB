import { test, expect } from './fixtures';

test('a late detail response updates only its own tab', async ({ page }) => {
  let release;
  const pending = new Promise((resolve) => (release = resolve));
  let count = 0;
  await page.route('**/api/sessions/*/details', async (route) => {
    count++;
    await pending;
    await route.continue();
  });
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const tabs = page.locator('.query-tabs');
    const label = tabs.locator('[role=tab] span').first();
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    const customers = page.getByRole('button', {
      name: 'customers',
      exact: true,
    });
    await customers.click();
    await expect(customers).toBeFocused();
    await expect(tabs.getByRole('tab')).toHaveCount(1);
    expect(count).toBe(0);
    await page
      .getByRole('button', {
        name: 'Otevřít detail objektu customers',
        exact: true,
      })
      .click();
    await expect.poll(() => count).toBe(1);
    await tabs.getByRole('tab', { name: /sqleditor_/ }).click();
    const done = page.waitForResponse((res) => res.url().endsWith('/details'));
    release();
    await done;
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await tabs.getByRole('tab', { name: 'customers' }).click();
    await expect(page.locator('.structure-table')).toBeVisible();
    await page
      .getByRole('button', { name: 'customers', exact: true })
      .dblclick();
    await expect(tabs.getByRole('tab')).toHaveCount(2);
    expect(count).toBe(1);
  } finally {
    release();
  }
});

test(
  'object tabs load independently, cache ' +
    'successful responses and reload only a newly ' +
    'opened object',
  async ({ page }) => {
    const requests = [];
    let fail = false;
    await page.route('**/api/sessions/*/details', async (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (fail && body.view === 'definition') {
        await route.fulfill({
          status: 400,
          json: { error: 'Definition temporarily unavailable' },
        });
        return;
      }
      await route.continue();
    });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('button', { name: 'customers', exact: true })
      .dblclick();
    await expect(page.locator('.structure-table')).toBeVisible();
    expect(requests.map((item) => item.view)).toEqual(['structure']);
    await page.getByRole('button', { name: 'Definice', exact: true }).click();
    await expect(page.locator('.definition-view pre')).toContainText(
      'CREATE TABLE customers',
    );
    expect(requests.map((item) => item.view)).toEqual([
      'structure',
      'definition',
    ]);
    await page.getByRole('button', { name: /^Struktura/ }).click();
    await expect(page.locator('.structure-table')).toBeVisible();
    await page.getByRole('button', { name: 'Definice', exact: true }).click();
    await expect(page.locator('.definition-view pre')).toContainText(
      'CREATE TABLE customers',
    );
    expect(requests).toHaveLength(2);
    await page
      .getByRole('button', { name: 'Zavřít objekt', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'customers', exact: true })
      .dblclick();
    await expect(page.locator('.structure-table')).toBeVisible();
    expect(requests).toHaveLength(3);
    fail = true;
    await page.getByRole('button', { name: 'Definice', exact: true }).click();
    await expect(page.locator('.object-panel [role=alert]')).toHaveText(
      'Definition temporarily unavailable',
    );
    await page.getByRole('button', { name: /^Struktura/ }).click();
    await expect(page.locator('.structure-table')).toBeVisible();
    expect(requests).toHaveLength(4);
    fail = false;
    await page.getByRole('button', { name: 'Definice', exact: true }).click();
    await expect(page.locator('.definition-view pre')).toContainText(
      'CREATE TABLE customers',
    );
    expect(requests).toHaveLength(5);
  },
);

test(
  'objects without columns open definition first ' +
    'and closing ignores a delayed ' +
    'response',
  async ({ page }) => {
    const requests = [];
    let release;
    await page.route('**/api/sessions/*/details', async (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (body.name === 'customers')
        await new Promise((resolve) => (release = resolve));
      await route.continue();
    });
    try {
      await page.goto('/');
      await expect(page.getByText('Dotaz dokončen')).toBeVisible();
      const group = page.getByRole('button', {
        name: 'Triggery 1',
        exact: true,
      });
      if ((await group.getAttribute('aria-expanded')) === 'false')
        await group.click();
      await page
        .getByRole('button', { name: 'log_new_order', exact: true })
        .dblclick();
      await expect(page.locator('.definition-view pre')).toContainText(
        'CREATE TRIGGER',
      );
      expect(requests.map((item) => item.view)).toEqual(['definition']);
      await page.getByRole('button', { name: /^Struktura/ }).click();
      await expect(
        page.getByRole('heading', {
          name: 'Tento objekt nemá sloupce',
          exact: true,
        }),
      ).toBeVisible();
      expect(requests.map((item) => item.view)).toEqual([
        'definition',
        'structure',
      ]);
      await page
        .getByRole('button', { name: 'Zobrazit definici', exact: true })
        .click();
      await expect(page.locator('.definition-view pre')).toContainText(
        'CREATE TRIGGER',
      );
      expect(requests).toHaveLength(2);
      await page
        .getByRole('button', { name: 'customers', exact: true })
        .dblclick();
      await expect.poll(() => !!release).toBe(true);
      await expect(
        page.locator('.object-panel .panel-tabs button').first(),
      ).toBeDisabled();
      await page
        .getByRole('button', { name: 'Zavřít objekt', exact: true })
        .click();
      const completed = page.waitForResponse(
        (response) =>
          response.url().endsWith('/details') &&
          response.request().postDataJSON().name === 'customers',
      );
      release();
      await completed;
      await expect(page.locator('.definition-view pre')).toContainText(
        'CREATE TRIGGER',
      );
      await expect(page.locator('.query-tabs')).not.toContainText('customers');
    } finally {
      release?.();
    }
  },
);
