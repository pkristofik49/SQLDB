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
    await page.getByRole('button', { name: 'orders', exact: true }).dblclick();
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
    route.fulfill({
      json: [
        { schema: 'APP', name: 'T', type: 'TABLE' },
        { schema: 'APP', name: 'V', type: 'VIEW' },
        { schema: 'APP', name: 'AUDIT_T', type: 'TRIGGER' },
      ],
    }),
  );
  const requests = [];
  let fail = false;
  const trigger =
    'CREATE TRIGGER AUDIT_T AFTER UPDATE ON T\nBEGIN NULL; END;\n/';
  const viewQuery =
    "AS SELECT 'EDITIONABLE' AS label, " +
    Array.from({ length: 60 }, (_, i) => `col_${i}`).join(', ') +
    ' FROM T';
  await page.route('**/api/sessions/oracle-ddl-options/details', (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (body.type === 'TRIGGER')
      return route.fulfill({
        json: {
          definition: trigger + '\nALTER TRIGGER "APP"."AUDIT_T" ENABLE;',
        },
      });
    if (body.type === 'VIEW' && body.view === 'definition')
      return route.fulfill({
        json: {
          definition:
            'CREATE OR REPLACE FORCE NONEDITIONABLE VIEW V ' + viewQuery,
          oracleCatalog: {
            fallback: false,
            fields: [
              { name: 'FORCE', kind: 'BOOLEAN', value: true },
              {
                name: 'NEW_FLAG',
                kind: 'BOOLEAN',
                value: false,
                description: 'From Oracle catalog',
              },
            ],
          },
        },
      });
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
  await page.getByRole('button', { name: /DDL options Oracle/ }).dblclick();
  await page.getByRole('button', { name: 'Tabulky 1', exact: true }).click();
  await page.getByRole('button', { name: 'T', exact: true }).dblclick();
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
  const flag = (name) =>
    page.getByRole('checkbox', { name: new RegExp('^' + name + ' ') });
  await expect(
    page.getByRole('checkbox', { name: /NONEDITIONABLE/ }),
  ).toHaveCount(0);
  await flag('CONSTRAINTS').uncheck();
  await expect(flag('CONSTRAINTS_AS_ALTER')).toBeDisabled();
  await expect(flag('REF_CONSTRAINTS')).toBeChecked();
  await flag('STORAGE').uncheck();
  await flag('SEGMENT_ATTRIBUTES').uncheck();
  await expect(flag('STORAGE')).toBeDisabled();
  await expect(flag('TABLESPACE')).toBeDisabled();
  await flag('SIZE_BYTE_KEYWORD').check();
  await flag('SQLTERMINATOR').check();
  await page.getByRole('spinbutton', { name: 'PCTSPACE' }).fill('140');
  await page
    .getByRole('combobox', { name: 'LOB_STORAGE' })
    .selectOption('SECUREFILE');
  await page
    .getByRole('combobox', { name: 'COLLATION_CLAUSE' })
    .selectOption('NEVER');
  expect(requests).toHaveLength(2);
  fail = true;
  await page.getByRole('button', { name: 'Generovat', exact: true }).click();
  await expect(page.locator('.object-panel [role="alert"]')).toHaveText(
    'Metadata unavailable',
  );
  const saved = () =>
    page.evaluate(() =>
      JSON.parse(
        localStorage.getItem(
          'sqldb-definition-options:oracle:oracle-ddl-options:TABLE',
        ),
      ),
    );
  expect(await saved()).toBeNull();
  const failedOptions = requests.at(-1).definitionOptions;
  fail = false;
  await page.getByRole('button', { name: 'Zkusit znovu', exact: true }).click();
  await expect(page.locator('.definition-view pre')).toContainText(
    'COMMENT ON',
  );
  expect(requests.at(-1).definitionOptions).toEqual(failedOptions);
  expect((await saved()).transforms).toEqual(failedOptions.transforms);
  expect(requests.at(-1).definitionOptions).toEqual({
    includeIndexes: false,
    includeComments: true,
    transforms: {
      EMIT_SCHEMA: false,
      CONSTRAINTS: false,
      SEGMENT_ATTRIBUTES: false,
      SIZE_BYTE_KEYWORD: true,
      SQLTERMINATOR: true,
      COLLATION_CLAUSE: 'NEVER',
      PCTSPACE: 140,
      LOB_STORAGE: 'SECUREFILE',
    },
  });
  await page.screenshot({ path: 'test-results/definition-options-oracle.png' });
  await page.getByRole('button', { name: 'Výchozí volby' }).click();
  await expect(flag('CONSTRAINTS')).toBeChecked();
  await expect(flag('SQLTERMINATOR')).not.toBeChecked();
  await expect(flag('STORAGE')).toBeEnabled();
  await expect(page.getByRole('spinbutton', { name: 'PCTSPACE' })).toHaveValue(
    '',
  );
  await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
  await expect(
    page.getByRole('checkbox', { name: 'Foreign keys' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  expect(
    await page
      .locator('.definition-settings')
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await page.getByRole('button', { name: 'Views 1', exact: true }).click();
  await page.getByRole('button', { name: 'V', exact: true }).dblclick();
  await expect(page.locator('.structure-table')).toBeVisible();
  await page.getByRole('button', { name: 'Definition', exact: true }).click();
  const preview = page.locator('.definition-view pre');
  await expect(preview).toContainText('FORCE NONEDITIONABLE VIEW');
  expect(requests.at(-1).definitionOptions).toBeUndefined();
  await page.locator('.definition-settings summary').click();
  await expect(flag('FORCE')).toBeChecked();
  await expect(flag('CONSTRAINTS')).toHaveCount(0);
  const omit = page.getByRole('checkbox', {
    name: 'Omit EDITIONABLE and NONEDITIONABLE',
  });
  await expect(omit).not.toBeChecked();
  await omit.check();
  await flag('NEW_FLAG').check();
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect
    .poll(() => requests.at(-1).definitionOptions?.transforms)
    .toEqual({ NEW_FLAG: true });
  expect(requests.at(-1).definitionOptions).not.toHaveProperty(
    'omitEditionClause',
  );
  const expected = 'CREATE OR REPLACE FORCE VIEW V ' + viewQuery;
  await expect(preview).toHaveText(expected);
  await expect(preview).toHaveCSS('white-space', 'pre');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const offset = await preview.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
      return el.scrollLeft;
    });
    expect(offset).toBeGreaterThan(0);
    await expect(page.locator('.definition-view button')).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copiedDDL = text;
        },
      },
    });
  });
  await page.locator('.definition-view button').click();
  expect(await page.evaluate(() => window.copiedDDL)).toBe(expected);
  await page.getByRole('combobox', { name: 'Language' }).selectOption('cs');
  await expect(
    page.getByRole('checkbox', {
      name: 'Vynechat EDITIONABLE a NONEDITIONABLE',
    }),
  ).toBeChecked();
  await page.getByRole('button', { name: 'Výchozí volby' }).click();
  await page.getByRole('button', { name: 'Generovat', exact: true }).click();
  await expect(preview).toContainText('FORCE NONEDITIONABLE VIEW');
  const hideEnable = page.getByRole('checkbox', {
    name: /Vynechat ALTER TRIGGER/,
  });
  await expect(hideEnable).toHaveCount(0);
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Triggery 1').click();
  await button('AUDIT_T').dblclick();
  await expect(preview).toContainText('ENABLE;');
  const panel = page.locator('.definition-settings');
  if (!(await panel.evaluate((el) => el.open)))
    await panel.locator('summary').click();
  await expect(hideEnable).not.toBeChecked();
  await hideEnable.check();
  await button('Generovat').click();
  await expect(preview).toHaveText(trigger);
  expect(requests.at(-1).definitionOptions).not.toHaveProperty(
    'omitTriggerEnable',
  );
  await page.locator('.definition-view button').click();
  expect(await page.evaluate(() => window.copiedDDL)).toBe(trigger);
  await button('Výchozí volby').click();
  await button('Generovat').click();
  await expect(preview).toContainText('ENABLE;');
});
