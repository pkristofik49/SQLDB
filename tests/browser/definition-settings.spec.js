import { test, expect } from './fixtures';

test('DDL options apply explicitly, persist and keep tab loading lazy', async ({
  page,
}) => {
  const requests = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/details'))
      requests.push(request.postDataJSON());
  });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  async function openDefinition() {
    await page.getByRole('button', { name: 'orders', exact: true }).click();
    await expect(page.locator('.structure-table')).toBeVisible();
    await page.getByRole('button', { name: 'Definice', exact: true }).click();
    await expect(page.locator('.definition-view pre')).toContainText(
      'CREATE TABLE orders',
    );
  }
  await openDefinition();
  await page.getByText('Nastavení definice', { exact: true }).click();
  const indexes = page.getByRole('checkbox', { name: 'Samostatné indexy' });
  await expect(indexes).not.toBeChecked();
  await expect(
    page.getByRole('checkbox', { name: 'Název schématu' }),
  ).toHaveCount(0);
  expect(requests.map((request) => request.view)).toEqual([
    'structure',
    'definition',
  ]);
  await indexes.check();
  expect(requests).toHaveLength(2);
  await page.getByRole('button', { name: 'Generovat', exact: true }).click();
  await expect(page.locator('.definition-view pre')).toContainText(
    'CREATE INDEX idx_orders_customer',
  );
  expect(requests.at(-1).definitionOptions).toEqual({ includeIndexes: true });
  await page.getByRole('button', { name: /^Struktura/ }).click();
  await page.getByRole('button', { name: 'Definice', exact: true }).click();
  await expect(page.locator('.definition-view pre')).toContainText(
    'CREATE INDEX idx_orders_status',
  );
  expect(requests).toHaveLength(3);
  await page.reload();
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await openDefinition();
  await expect(page.locator('.definition-view pre')).toContainText(
    'CREATE INDEX idx_orders_status',
  );
  await page.getByText('Nastavení definice', { exact: true }).click();
  await expect(indexes).toBeChecked();
  await indexes.uncheck();
  await page.getByRole('button', { name: 'Generovat', exact: true }).click();
  await expect(page.locator('.definition-view pre')).not.toContainText(
    'CREATE INDEX',
  );
  await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
  await expect(
    page.getByRole('checkbox', { name: 'Standalone indexes' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('Oracle definition controls send chosen flags and retry failures', async ({
  page,
}) => {
  const profile = {
    id: 'oracle-ddl-options',
    name: 'DDL options',
    type: 'oracle',
    host: 'test',
    username: 'APP',
    hasSavedPassword: true,
  };
  await page.route('**/api/connections', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: [...(await response.json()), profile] });
  });
  await page.route('**/api/connections/oracle-ddl-options/connect', (route) =>
    route.fulfill({ json: { sessionId: 'oracle-ddl-options', profile } }),
  );
  await page.route('**/api/sessions/oracle-ddl-options/objects', (route) =>
    route.fulfill({ json: [{ schema: 'APP', name: 'T', type: 'TABLE' }] }),
  );
  const requests = [];
  let fail = false;
  await page.route('**/api/sessions/oracle-ddl-options/details', (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (fail)
      return route.fulfill({
        status: 500,
        json: { error: 'Metadata unavailable' },
      });
    return route.fulfill({
      json:
        body.view === 'structure'
          ? { columns: [{ name: 'ID', type: 'NUMBER', position: 1 }] }
          : {
              definition: body.definitionOptions
                ? 'CREATE TABLE "T"(id NUMBER);\n' +
                  'COMMENT ON TABLE "T" IS \'Test\';'
                : 'CREATE TABLE "APP"."T"(id NUMBER);',
            },
    });
  });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page.getByRole('button', { name: /DDL options Oracle/ }).click();
  await page.getByRole('button', { name: 'Tabulky 1', exact: true }).click();
  await page.getByRole('button', { name: 'T', exact: true }).click();
  await expect(page.locator('.structure-table')).toBeVisible();
  await page.getByRole('button', { name: 'Definice', exact: true }).click();
  await expect(page.locator('.definition-view pre')).toContainText('"APP"');
  await page.getByText('Nastavení definice', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Název schématu' }).uncheck();
  await page
    .getByRole('checkbox', {
      name: 'Komentáře tabulky/view a sloupců',
      exact: true,
    })
    .check();
  await page
    .getByRole('checkbox', {
      name: 'Omezení (PK, UNIQUE, CHECK, FK)',
      exact: true,
    })
    .uncheck();
  await page
    .getByRole('checkbox', {
      name: 'Fyzické atributy a tablespace',
      exact: true,
    })
    .uncheck();
  expect(requests).toHaveLength(2);
  fail = true;
  await page.getByRole('button', { name: 'Generovat', exact: true }).click();
  await expect(page.locator('.object-panel [role="alert"]')).toHaveText(
    'Metadata unavailable',
  );
  fail = false;
  await page.getByRole('button', { name: 'Zkusit znovu', exact: true }).click();
  await expect(page.locator('.definition-view pre')).toContainText(
    'COMMENT ON',
  );
  expect(requests.at(-1).definitionOptions).toEqual({
    includeSchema: false,
    includeIndexes: false,
    includeComments: true,
    includeConstraints: false,
    includeStorage: false,
  });
  await page.screenshot({ path: 'test-results/definition-options-oracle.png' });
});
