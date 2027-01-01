import { test, expect } from './fixtures';

async function mockOracle(page, schemas, readOnly = true) {
  const profile = {
    id: 'schema-browser-test',
    name: 'Schema browser test',
    type: 'oracle',
    host: 'db.example.test',
    port: 1521,
    database: 'service',
    username: 'APP',
    readOnly,
  };
  const base = '**/api/sessions/schema-browser-session';
  await page.route('**/api/connections', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: [...(await response.json()), profile] });
  });
  await page.route('**/api/connections/schema-browser-test/connect', (route) =>
    route.fulfill({ json: { sessionId: 'schema-browser-session', profile } }),
  );
  await page.route(base + '/schemas', schemas);
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  return {
    base,
    async select() {
      await page
        .getByRole('button', { name: /Schema browser test Oracle/ })
        .dblclick();
    },
  };
}

test('joined packages, selection, compile and confirmed drop', async ({
  page,
}) => {
  const { base, select } = await mockOracle(
    page,
    (r) => r.fulfill({ json: [] }),
    false,
  );
  const spec = { schema: 'APP', type: 'PACKAGE', name: 'PKG' };
  const body = { ...spec, type: 'PACKAGE BODY', status: 'INVALID' };
  let objects = [spec, body, { ...spec, name: 'SECOND' }];
  const calls = [];
  await page.route(base + '/objects**', (r) => r.fulfill({ json: objects }));
  await page.route(base + '/details', (r) =>
    r.fulfill({
      json: { definition: r.request().postDataJSON().type },
    }),
  );
  await page.route(base + '/object-action', (r) => {
    const data = r.request().postDataJSON();
    calls.push(data);
    if (data.action === 'drop') objects = [];
    return r.fulfill({
      json: {
        backup: data.action === 'drop' ? 'backup/test.sql' : undefined,
        results: data.objects.map((object) => ({ object })),
      },
    });
  });
  await page.route('**/api/settings', (r) =>
    r.request().method() === 'PUT'
      ? r.fulfill({
          json: { settings: { separatePackages: false }, appearance: {} },
        })
      : r.fallback(),
  );
  await select();
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Připojit').click();
  await expect(button('Těla balíčků 1')).toBeVisible();
  await page
    .locator('.activity-bottom')
    .getByRole('button', {
      name: 'Nastavení',
      exact: true,
    })
    .click();
  await button('DB Explorer').click();
  const toggle = page.getByRole('switch', { name: /Zobrazovat specifikace/ });
  await toggle.click();
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();
  await button('Uložit změny').click();
  await expect(button('Těla balíčků 1')).toHaveCount(0);
  await button('Balíčky 2').click();
  await expect(button('PKG').locator('.invalid')).toBeVisible();
  await button('Otevřít tělo balíčku PKG').click();
  await expect(page.locator('.definition-view pre')).toHaveText('PACKAGE BODY');
  await button('PKG').click();
  await button('SECOND').click({ modifiers: ['Control'] });
  const actions = page.locator('.explorer-actions button');
  await page.locator('.explorer-pane').screenshot({
    path: 'test-results/package-actions.png',
  });
  await actions.first().click();
  const dialog = page.locator('.object-action');
  await dialog.screenshot({ path: 'test-results/compile-dialog.png' });
  await dialog.getByRole('button', { name: /Kompilovat/ }).click();
  await expect(dialog.locator('li')).toHaveText([
    /APP.PKG.*✓/,
    /APP.SECOND.*✓/,
  ]);
  expect(calls[0].separatePackages).toBe(false);
  await page.keyboard.press('Escape');
  await actions.last().click();
  await dialog.screenshot({ path: 'test-results/drop-dialog.png' });
  await dialog.getByText('Zrušit').click();
  expect(calls).toHaveLength(1);
  await actions.last().click();
  await dialog.getByText('Zálohovat DDL a odstranit').click();
  await expect(dialog).toContainText('backup/test.sql');
  expect(calls[1].confirmed).toBe(true);
  expect(calls[1].objects).toEqual([spec, { ...spec, name: 'SECOND' }]);
  await page.keyboard.press('Escape');
  await expect(button('PKG')).toHaveCount(0);
});

test('Oracle links, public synonyms and dropped versions', async ({ page }) => {
  const { base, select } = await mockOracle(page, (route) =>
    route.fulfill({ json: [] }),
  );
  const schema = 'APP';
  const objects = [
    { schema, name: 'REMOTE', type: 'DATABASE LINK' },
    { schema, name: 'ALIAS', type: 'PUBLIC SYNONYM', hint: 'ORDERS' },
    ...[1, 2].map((id) => ({
      schema,
      name: 'BIN$' + id,
      type: 'RECYCLE BIN',
      label: 'OLD',
      hint: 'TABLE · 2026-01-0' + id + ':12:00:00',
    })),
  ];
  await page.route(base + '/objects**', (route) =>
    route.fulfill({ json: objects }),
  );
  await page.route(base + '/details', (route) => {
    const { name } = route.request().postDataJSON();
    const json =
      name === 'ALIAS'
        ? { definition: 'CREATE PUBLIC SYNONYM ALIAS FOR APP.ORDERS;' }
        : name === 'REMOTE'
          ? { properties: { host: 'server.example.test' } }
          : { properties: { object_name: name } };
    return route.fulfill({ json });
  });
  await select();
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Připojit').click();
  await button('Databázové odkazy 1').click();
  await button('REMOTE').dblclick();
  const properties = page.locator('.object-properties');
  await expect(properties).toContainText('server.example.test');
  await button('Veřejná synonyma 1').click();
  const search = page.locator('.explorer-search input');
  await search.fill('ORDERS');
  await button('ALIAS').dblclick();
  await expect(button('ALIAS')).toHaveText('ALIAS');
  await expect(page.locator('.explorer-actions button').last()).toBeDisabled();
  await expect(page.locator('.definition-view pre')).toContainText('ORDERS');
  await search.clear();
  await button('Koš 2').click();
  for (const id of [2, 1]) {
    const row = page.locator(`.object-name[title^="APP.BIN$${id} "]`);
    await expect(row).toHaveText('OLD');
    await row.dblclick();
    await expect(properties).toContainText('BIN$' + id);
  }
});

test('manual schema refresh is scoped to the selected branch', async ({
  page,
}) => {
  await page.route('**/api/settings', async (route) => {
    const data = await (await route.fetch()).json();
    await route.fulfill({ json: { ...data, autoLoadObjects: false } });
  });
  const { base, select } = await mockOracle(page, (route) =>
    route.fulfill({ json: ['REPORTS'] }),
  );
  const calls = [];
  await page.route(base + '/objects**', (route) => {
    const url = new URL(route.request().url());
    calls.push(url.search);
    const schema = url.searchParams.get('schema') || 'APP';
    const type = url.searchParams.get('type') || 'TABLE';
    return route.fulfill({ json: [{ schema, type, name: schema + '_ROW' }] });
  });
  await select();
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).click();
  await click('Připojit');
  await click('Ostatní schémata');
  await click('REPORTS');
  const other = page.locator('.other-schemas');
  await expect(other.locator('.object-group-heading')).toHaveCount(29);
  expect(calls).toEqual([]);
  await click('Obnovit Pohledy ve schématu REPORTS');
  await expect(other.locator('.schema-heading small')).toHaveText('1');
  await expect(other.getByText('REPORTS_ROW')).toHaveCount(0);
  await other.getByRole('button', { name: 'Pohledy 1' }).click();
  await expect(other.getByText('REPORTS_ROW')).toBeVisible();
  await click('Obnovit Pohledy ve schématu APP');
  const main = page.locator('.database-tree > .schema-group .schema-heading');
  await expect(main.locator('small')).toHaveText('1');
  await expect(page.getByText('APP_ROW')).toHaveCount(0);
  await click('Obnovit schéma APP');
  await expect(page.getByRole('button', { name: 'Tabulky 1' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(other.getByText('REPORTS_ROW')).toBeVisible();
  await click('Obnovit schéma REPORTS');
  await expect(other.getByRole('button', { name: 'Tabulky 1' })).toBeVisible();
  expect(calls).toEqual([
    '?schema=REPORTS&type=VIEW',
    '?schema=APP&type=VIEW',
    '',
    '?schema=REPORTS',
  ]);
});

test('other schemas load lazily and preserve cached navigation', async ({
  page,
}) => {
  let lists = 0;
  const { base, select } = await mockOracle(page, (route) => {
    lists++;
    return route.fulfill({ json: ['Report & Co', 'EMPTY'] });
  });
  const calls = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(base + '/objects**', async (route) => {
    const schema = new URL(route.request().url()).searchParams.get('schema');
    calls.push(schema);
    if (schema) await gate;
    await route.fulfill({
      json:
        schema === 'EMPTY'
          ? []
          : [
              {
                schema: schema || 'APP',
                name: schema ? 'REPORT_VIEW' : 'OWN_TABLE',
                type: schema ? 'VIEW' : 'TABLE',
              },
            ],
    });
  });
  let detail;
  await page.route(base + '/details', (route) => {
    detail = route.request().postDataJSON();
    return route.fulfill({
      json: {
        definition: 'CREATE VIEW "Report & Co".REPORT_VIEW AS SELECT 1;',
      },
    });
  });
  await select();
  await page.getByRole('button', { name: 'Připojit', exact: true }).click();
  const other = page.getByRole('button', { name: 'Ostatní schémata' });
  await expect(other).toHaveAttribute('aria-expanded', 'false');
  expect(lists).toBe(0);
  expect(calls).toEqual([null]);
  await other.click();
  const schema = page.getByRole('button', { name: 'Report & Co', exact: true });
  await expect(schema).toBeVisible();
  expect(calls).toEqual([null]);
  await schema.click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Načítání' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Spustit dotaz/ }),
  ).toBeDisabled();
  release();
  const viewGroup = page
    .locator('.other-schemas')
    .getByRole('button', { name: 'Pohledy 1', exact: true });
  await expect(viewGroup).toHaveAttribute('aria-expanded', 'false');
  await viewGroup.click();
  await page.getByRole('button', { name: 'Tabulky 1', exact: true }).click();
  await page.getByRole('button', { name: 'OWN_TABLE', exact: true }).click();
  await page
    .getByRole('button', { name: 'REPORT_VIEW', exact: true })
    .click({ modifiers: ['Shift'] });
  await expect(page.locator('.object-name[aria-pressed=true]')).toHaveText([
    'OWN_TABLE',
    'REPORT_VIEW',
  ]);
  expect(detail).toBeUndefined();
  await page
    .getByRole('button', { name: 'REPORT_VIEW', exact: true })
    .dblclick();
  await page.getByRole('button', { name: 'Definice', exact: true }).click();
  await expect(page.locator('.definition-view pre')).toContainText(
    '"Report & Co".REPORT_VIEW',
  );
  expect(detail.schema).toBe('Report & Co');
  expect(detail.view).toBe('definition');
  await schema.click();
  await schema.click();
  await other.click();
  await other.click();
  expect(lists).toBe(1);
  expect(calls).toEqual([null, 'Report & Co']);
  await page.getByRole('button', { name: 'EMPTY', exact: true }).click();
  await expect(
    page
      .locator('.other-schemas')
      .getByText('Databáze neobsahuje dostupné objekty.'),
  ).toBeVisible();
  await page.getByRole('button', { name: /Demo · E-shop SQLite/ }).dblclick();
  await expect(other).toHaveCount(0);
  await select();
  await expect(schema).toHaveAttribute('aria-expanded', 'true');
  expect(lists).toBe(1);
  expect(calls).toEqual([null, 'Report & Co', 'EMPTY']);
  await page.getByRole('button', { name: 'Obnovit objekty' }).click();
  await expect(other).toHaveAttribute('aria-expanded', 'false');
  expect(lists).toBe(1);
  await other.click();
  await expect(schema).toBeVisible();
  expect(lists).toBe(2);
  expect(calls).toEqual([null, 'Report & Co', 'EMPTY', null]);
});

test('schema errors retry on expansion and an empty list is explicit', async ({
  page,
}) => {
  let lists = 0;
  const { base, select } = await mockOracle(page, (route) => {
    lists++;
    return route.fulfill(
      lists === 1
        ? { status: 500, json: { error: 'Catalog unavailable' } }
        : { json: [] },
    );
  });
  await page.route(base + '/objects', (route) => route.fulfill({ json: [] }));
  await select();
  await page.getByRole('button', { name: 'Připojit', exact: true }).click();
  const other = page.getByRole('button', { name: 'Ostatní schémata' });
  await other.click();
  await expect(page.getByRole('alert')).toHaveText('Catalog unavailable');
  await other.click();
  await other.click();
  await expect(page.getByText('Žádná další dostupná schémata.')).toBeVisible();
  expect(lists).toBe(2);
  await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
  await expect(
    page.getByRole('button', { name: 'Other schemas' }),
  ).toBeVisible();
});
