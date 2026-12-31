import { test, expect } from './fixtures';

test(
  'table trigger and index tabs load lazily, cache ' +
    'lists and open the selected ' +
    'definition',
  async ({ page }) => {
    const requests = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/details'))
        requests.push(request.postDataJSON());
    });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page.getByRole('button', { name: 'orders', exact: true }).dblclick();
    const panel = page.locator('.object-panel'),
      tabs = panel.locator('.panel-tabs');
    await expect(panel.locator('.structure-table')).toBeVisible();
    const labels = await tabs.locator('button').allTextContents();
    expect(
      labels.slice(0, 4).map((text) => text.replace(/\d+/g, '').trim()),
    ).toEqual(['Struktura', 'Definice', 'Triggery', 'Indexy']);
    expect(requests.map((item) => item.view)).toEqual(['structure']);
    await tabs.getByRole('button', { name: 'Triggery', exact: true }).click();
    await expect(
      panel.getByRole('button', { name: 'log_new_order', exact: true }),
    ).toBeVisible();
    expect(requests.map((item) => item.view)).toEqual([
      'structure',
      'triggers',
    ]);
    await tabs.getByRole('button', { name: 'Indexy', exact: true }).click();
    await expect(
      panel.getByRole('button', { name: 'idx_orders_status', exact: true }),
    ).toBeVisible();
    await expect(panel.locator('.index-columns')).toContainText([
      '"customer_id"',
      '"status"',
    ]);
    expect(requests.map((item) => item.view)).toEqual([
      'structure',
      'triggers',
      'indexes',
    ]);
    await tabs.getByRole('button', { name: /^Triggery/ }).click();
    await expect(
      panel.getByRole('button', { name: 'log_new_order', exact: true }),
    ).toBeVisible();
    expect(requests).toHaveLength(3);
    await panel
      .getByRole('button', { name: 'log_new_order', exact: true })
      .click();
    await expect(panel.locator('.definition-view pre')).toContainText(
      'CREATE TRIGGER log_new_order',
    );
    expect(requests.at(-1)).toMatchObject({
      name: 'log_new_order',
      type: 'TRIGGER',
      view: 'definition',
    });
    await expect(tabs.getByRole('button', { name: /^Triggery/ })).toHaveCount(
      0,
    );
    await page.getByRole('button', { name: 'orders', exact: true }).dblclick();
    await expect(panel.locator('.table-objects')).toContainText(
      'log_new_order',
    );
    await tabs.getByRole('button', { name: /^Indexy/ }).click();
    await panel
      .getByRole('button', { name: 'idx_orders_status', exact: true })
      .click();
    await expect(panel.locator('.definition-view pre')).toContainText(
      'CREATE INDEX idx_orders_status',
    );
    expect(requests.at(-1)).toMatchObject({
      name: 'idx_orders_status',
      type: 'INDEX',
      view: 'definition',
    });
    await page
      .getByRole('button', { name: 'customer_orders', exact: true })
      .dblclick();
    await expect(panel.locator('.structure-table')).toBeVisible();
    await expect(
      tabs.getByRole('button', { name: /^Triggery|^Indexy/ }),
    ).toHaveCount(0);
  },
);

test(
  'empty trigger lists and implicit SQLite indexes ' +
    'display correctly in both languages and on ' +
    'mobile',
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('button', { name: 'customers', exact: true })
      .dblclick();
    const panel = page.locator('.object-panel'),
      tabs = panel.locator('.panel-tabs');
    await tabs.getByRole('button', { name: 'Triggery', exact: true }).click();
    await expect(
      panel.getByText('Tabulka nemá žádné dostupné triggery.', { exact: true }),
    ).toBeVisible();
    await tabs.getByRole('button', { name: 'Indexy', exact: true }).click();
    await expect(
      panel.getByText('Automatický index', { exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByRole('columnheader', { name: 'Jedinečný', exact: true }),
    ).toBeVisible();
    await expect(panel.locator('.table-objects-table tbody tr')).toContainText(
      'Ano',
    );
    await page
      .getByRole('combobox', { name: 'Jazyk', exact: true })
      .selectOption('en');
    await expect(tabs.getByRole('button', { name: /^Triggers/ })).toBeVisible();
    await expect(
      panel.getByText('Automatic index', { exact: true }),
    ).toBeVisible();
    await page.locator('.theme-picker select').selectOption('light');
    await page.screenshot({
      path: 'test-results/table-tabs-desktop.png',
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole('button', { name: 'Hide sidebar', exact: true })
      .click();
    await tabs.getByRole('button', { name: /^Indexes/ }).click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: 'test-results/table-tabs-mobile.png',
      fullPage: true,
    });
  },
);
