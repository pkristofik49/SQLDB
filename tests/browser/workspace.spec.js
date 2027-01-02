import { test, expect, openPostgresUser } from './fixtures';

test('footer shows the version after SQLDB on desktop and mobile', async ({
  page,
}) => {
  const build = await (await page.request.get('/api/health')).json();
  const embedded = build.commit
    ? `${build.version} · ${build.commit}`
    : build.version;
  const footer = page.locator('.statusbar');
  const version = footer.locator('.status-brand + .status-version');
  await page.route('**/api/health', (route) => route.abort());
  await page.goto('/');
  await expect(version).toHaveText(embedded);
  await expect(page.locator('.sidebar-bottom')).toHaveCount(0);
  await expect(footer.locator('svg')).toHaveCount(0);
  await page.route('**/api/health', (route) =>
    route.fulfill({ json: { ok: true, version: '1.029', commit: '8c57372' } }),
  );
  await page.reload();
  await expect(version).toHaveText('1.029 · 8c57372');
  await expect(footer.locator('.status-brand')).toHaveText('SQLDB');
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 844 });
    if (width === 390) {
      await page.reload();
      await expect(page.locator('.sidebar')).toBeHidden();
      await expect(version).toHaveText('1.029 · 8c57372');
    }
    await expect(version).toBeInViewport({ ratio: 1 });
    await footer.screenshot({ path: `test-results/version-${width}.png` });
  }
});

test('editor scrollbars keep SQL highlighting aligned', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const field = page.locator('.code-input').first();
  await field.fill('SELECT 1;\n'.repeat(60) + '-- ' + 'x'.repeat(350));
  const position = await field.evaluate((input) => {
    input.scrollTop = input.scrollHeight;
    input.scrollLeft = input.scrollWidth;
    return [input.scrollLeft, input.scrollTop];
  });
  expect(Math.min(...position)).toBeGreaterThan(0);
  const preview = page.locator('.code-highlight').first();
  await expect
    .poll(() => preview.evaluate((el) => [el.scrollLeft, el.scrollTop]))
    .toEqual(position);
});

test('database icons match the engine across both themes', async ({ page }) => {
  // Leave room for the label and the folder assignment on a single row.
  await page.addInitScript(() => {
    localStorage.setItem('sqldb-layout', JSON.stringify({ sidebarWidth: 410 }));
  });
  const demo = (await (await page.request.get('/api/connections')).json()).find(
    (item) => item.id === 'demo-sqlite',
  );
  const catalog = [
    { id: 'pg', type: 'postgres', name: 'Reports', port: 5432 },
    { id: 'ora', type: 'oracle', name: 'Sales', port: 1521 },
    { ...demo, id: demo.databaseId },
  ];
  await page.route('**/api/databases', (route) =>
    route.fulfill({
      json: catalog.map((db) => ({
        host: 'localhost',
        database: 'test',
        ...db,
      })),
    }),
  );
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const tab = page.locator(
    '.connection-tab[aria-selected=true] .database-icon',
  );
  await expect(tab).toHaveAttribute('data-type', 'sqlite');
  for (const theme of ['dark', 'light']) {
    if (theme === 'light')
      await page.locator('.theme-picker select').selectOption('light');
    const colors = new Set();
    for (const { id, type, name } of catalog) {
      const group = page.locator(`[data-database-id="${id}"]`);
      const heading = group.locator('.database-group-toggle');
      await expect(heading).toHaveText(name, { useInnerText: true });
      expect((await heading.boundingBox()).height).toBeLessThanOrEqual(32);
      if (type !== 'sqlite')
        await expect(group.locator('.connection-item')).toHaveCount(0);
      const icon = heading.locator('.database-icon');
      await expect(icon).toHaveAttribute('data-type', type);
      const color = await icon.evaluate((el) => getComputedStyle(el).color);
      colors.add(color);
      if (type === 'sqlite') await expect(tab).toHaveCSS('color', color);
    }
    expect(colors.size).toBe(3);
    await page
      .getByRole('button', { name: 'Nová databáze', exact: true })
      .click();
    const options = page.locator('.database-engine');
    for (const { type } of catalog) {
      await options.locator('select').selectOption(type);
      await expect(options.locator('.database-icon')).toHaveAttribute(
        'data-type',
        type,
      );
    }
    await options.screenshot({ path: `test-results/icons-${theme}.png` });
    await page.keyboard.press('Escape');
    await page.locator('[data-item="explorer"]').click();
  }
});

test(
  'actual SQLite query, filtering, CSV, explorer, ' +
    'SQL errors and ' +
    'history',
  async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await expect(
      page.getByRole('cell', { name: 'Anna Nováková', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('textbox', { name: 'Filtrovat výsledky', exact: true })
      .fill('Brno');
    await expect(
      page.getByRole('cell', { name: 'Brno', exact: true }),
    ).toHaveCount(2);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportovat', exact: true }).click();
    expect((await download).suggestedFilename()).toMatch(/\.csv$/);
    await page
      .getByRole('button', { name: 'customers', exact: true })
      .dblclick();
    await expect(
      page.getByRole('heading', { name: 'customers.' }),
    ).toBeVisible();
    await expect(
      page.getByRole('cell', { name: 'NOT NULL', exact: true }),
    ).toHaveCount(4);
    await page.getByRole('button', { name: 'Definice', exact: true }).click();
    await expect(page.locator('.definition-view pre')).toContainText(
      'CREATE TABLE customers',
    );
    await expect(page.locator('.definition-view code')).toHaveCSS(
      'font-size',
      '14px',
    );
    await page
      .getByRole('button', { name: 'Zobrazit data', exact: true })
      .click();
    await expect(
      page.getByRole('cell', { name: 'Anna Nováková', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('textbox', { name: 'SQL editor', exact: true })
      .fill('SELECT missing_column FROM customers;');
    await page
      .getByRole('textbox', { name: 'SQL editor', exact: true })
      .press('Control+Enter');
    await expect(
      page.getByRole('heading', { name: 'Dotaz se nepodařilo provést' }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Historie SQL', exact: true })
      .click();
    await expect(page.locator('.history-entry').first()).toContainText(
      'missing_column',
    );
    await expect(page.locator('.history-entry pre').first()).toHaveCSS(
      'font-size',
      '14px',
    );
    await page.screenshot({ path: 'test-results/history.png', fullPage: true });
    expect(errors).toEqual([]);
  },
);

test('PostgreSQL user without a saved password prompts at login', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const name = `Test PostgreSQL ${Date.now()}`;
  await openPostgresUser(page, name);
  await page.getByRole('button', { name: 'Uložit uživatele' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  const profiles = await (await page.request.get('/api/connections')).json();
  const profile = profiles.find((p) => p.databaseName === name);
  try {
    expect(profile.password).toBeUndefined();
    const group = page.locator(`[data-database-id="${profile.databaseId}"]`);
    await group.getByRole('button', { name: /Reader PostgreSQL/ }).dblclick();
    await expect(
      page.getByRole('heading', { name: 'Připojit k databázi' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Zrušit', exact: true }).click();
  } finally {
    await page.request.delete(`/api/databases/${profile.databaseId}`, {
      data: {},
    });
  }
});

test(
  'Oracle Thick profile can be saved and reopened ' +
    'with its client ' +
    'directory',
  async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('button', { name: 'Nová databáze', exact: true })
      .click();
    const name = `Test Oracle Thick ${Date.now()}`;
    await page.getByLabel('Název databáze', { exact: true }).fill(name);
    await page.locator('.database-engine select').selectOption('oracle');
    await page
      .getByRole('textbox', { name: 'Service name', exact: true })
      .fill('testservice');
    await page
      .getByLabel('Režim Oracle', { exact: true })
      .selectOption('thick');
    await page
      .getByRole('textbox', {
        name: 'Složka knihoven Oracle Clientu',
        exact: true,
      })
      .fill('C:\\Oracle\\client');
    await page
      .getByRole('button', { name: 'Uložit databázi', exact: true })
      .click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    const databases = await (await page.request.get('/api/databases')).json();
    const database = databases.find((db) => db.name === name);
    try {
      expect(database.oracleMode).toBe('thick');
      expect(database.oracleClientLibDir).toBe('C:\\Oracle\\client');
      expect(database.password).toBeUndefined();
      await page
        .getByRole('button', {
          name: `Upravit databázi ${name}`,
          exact: true,
        })
        .click();
      await expect(
        page.getByLabel('Režim Oracle', { exact: true }),
      ).toHaveValue('thick');
      await expect(
        page.getByRole('textbox', {
          name: 'Složka knihoven Oracle Clientu',
          exact: true,
        }),
      ).toHaveValue('C:\\Oracle\\client');
    } finally {
      if (database)
        await page.request.delete(`/api/databases/${database.id}`, {
          data: {},
        });
    }
  },
);

test(
  'Oracle explorer shows collapsed categories, ' +
    'empty types and object ' +
    'definitions',
  async ({ page }) => {
    const profile = {
      id: 'oracle-catalog-ui',
      name: 'Oracle catalog UI',
      type: 'oracle',
      host: 'db.example.test',
      port: 1521,
      database: 'service',
      username: 'APP',
      readOnly: true,
      ssl: false,
    };
    const catalog = [
      { schema: 'APP', name: 'T_CUSTOMERS', type: 'TABLE' },
      { schema: 'APP', name: 'V_CUSTOMERS', type: 'VIEW', status: 'VALID' },
      {
        schema: 'APP',
        name: 'TRG_CUSTOMERS',
        type: 'TRIGGER',
        status: 'INVALID',
        activation: 'DISABLED',
      },
      { schema: 'APP', name: 'CUSTOMER_TYPE', type: 'TYPE BODY' },
    ];
    await page.route('**/api/connections', async (route) => {
      const response = await route.fetch();
      const profiles = await response.json();
      await route.fulfill({ json: [...profiles, profile] });
    });
    await page.route('**/api/connections/oracle-catalog-ui/connect', (route) =>
      route.fulfill({ json: { sessionId: 'oracle-catalog-session', profile } }),
    );
    await page.route(
      '**/api/sessions/oracle-catalog-session/objects',
      (route) => route.fulfill({ json: catalog }),
    );
    const trigger = `CREATE TRIGGER TRG_CUSTOMERS BEFORE INSERT ON T_CUSTOMERS
FOR EACH ROW
DECLARE
  prog_name CONSTANT VARCHAR2(128) := upper($$plsql_unit);
  prog_user CONSTANT VARCHAR2(12) := substr(prog_name, 1, 12);
  v_count NUMBER := 42;
BEGIN
  /* Keep the original text
  null;
  /**/
  IF :NEW.id IS NULL THEN
    DBMS_OUTPUT.PUT_LINE(q'[don't SELECT <img src=x onerror=alert(1)>]');
  END IF;
EXCEPTION WHEN OTHERS THEN RAISE;
END;`;
    await page.route(
      '**/api/sessions/oracle-catalog-session/details',
      (route) =>
        route.fulfill({
          json: {
            columns: [],
            definition:
              route.request().postDataJSON().type === 'TRIGGER'
                ? trigger
                : 'CREATE ' +
                  route.request().postDataJSON().type +
                  ' ' +
                  route.request().postDataJSON().name,
          },
        }),
    );
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('button', { name: /Oracle catalog UI Oracle/ })
      .dblclick();
    await page.getByRole('button', { name: 'Připojit', exact: true }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await page.locator('.code-input').fill(trigger);
    const checkOracleSyntax = async (code) => {
      await expect(
        code.locator('.syntax-function').filter({ hasText: 'PUT_LINE' }),
      ).toHaveText('PUT_LINE');
      await expect(
        code.locator('.syntax-keyword').filter({ hasText: '$$plsql_unit' }),
      ).toHaveText('$$plsql_unit');
      await expect(
        code.locator('.syntax-function').filter({ hasText: 'substr' }),
      ).toHaveText('substr');
    };
    await checkOracleSyntax(page.locator('.code-highlight'));
    for (const name of [
      'Pohledy 1',
      'Triggery 1',
      'Typy 0',
      'Těla typů 1',
      'Balíčky 0',
      'Synonyma 0',
    ]) {
      await expect(
        page.getByRole('button', { name, exact: true }),
      ).toHaveAttribute('aria-expanded', 'false');
    }
    await page.getByRole('button', { name: 'Pohledy 1', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'V_CUSTOMERS', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Triggery 1', exact: true }).click();
    const view = page.locator('.object-name[title="APP.V_CUSTOMERS"]');
    const invalid = page.locator('.object-name[title="APP.TRG_CUSTOMERS"]');
    await expect(view).toHaveText('V_CUSTOMERS');
    await expect(view.locator('.object-cross')).toHaveCount(0);
    await expect(invalid).toHaveText('TRG_CUSTOMERS');
    const cross = invalid.locator('.object-cross');
    await expect(cross).toBeVisible();
    await expect(cross).toHaveCSS('color', 'rgb(255, 98, 98)');
    await page.locator('.explorer-pane').screenshot({
      path: 'test-results/explorer-status.png',
    });
    await page
      .getByRole('button', { name: 'TRG_CUSTOMERS', exact: true })
      .dblclick();
    await expect(page.locator('.definition-view pre')).toContainText(
      'CREATE TRIGGER TRG_CUSTOMERS',
    );
    const definition = page.locator('.definition-view pre');
    await expect(definition).toHaveText(trigger);
    await checkOracleSyntax(definition);
    await expect(
      definition.locator('.syntax-keyword').filter({ hasText: /^EXCEPTION$/ }),
    ).toBeVisible();
    await expect(definition.locator('.syntax-number').last()).toHaveText('42');
    await expect(definition.locator('.syntax-comment')).toContainText(
      'Keep the original text',
    );
    await expect(definition.locator('.syntax-string')).toHaveText(
      "q'[don't SELECT <img src=x onerror=alert(1)>]'",
    );
    await expect(definition.locator('img')).toHaveCount(0);
    const color = await definition
      .locator('.syntax-keyword')
      .first()
      .evaluate((element) => getComputedStyle(element).color);
    await page.locator('.theme-picker select').selectOption('light');
    await expect(cross).toHaveCSS('color', 'rgb(191, 21, 31)');
    expect(
      await definition
        .locator('.syntax-keyword')
        .first()
        .evaluate((element) => getComputedStyle(element).color),
    ).not.toBe(color);
    await expect(definition).toHaveText(trigger);
    await page
      .getByRole('button', { name: 'Těla typů 1', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'CUSTOMER_TYPE', exact: true })
      .dblclick();
    await expect(page.locator('.definition-view pre')).toContainText(
      'CREATE TYPE BODY CUSTOMER_TYPE',
    );
    const source = definition.locator('code');
    await expect(source).toHaveCSS('font-size', '14px');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(source).toHaveCSS('font-size', '13px');
  },
);

test('PWA registration, manifest and offline editor are available', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const manifest = await (
    await page.request.get('/manifest.webmanifest')
  ).json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.some((i) => i.sizes === '512x512')).toBe(true);
  await page
    .getByRole('textbox', { name: 'SQL editor', exact: true })
    .fill('-- offline draft\nSELECT 42;');
  await expect(page.locator('.query-tab .unsaved-dot')).toHaveAttribute(
    'title',
    /Uloženo v .*\.sql/,
  );
  await page.reload();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('textbox', { name: 'SQL editor', exact: true }),
  ).toHaveValue('-- offline draft\nSELECT 42;');
  await expect(page.locator('.offline-banner')).toBeVisible();
  await page
    .getByRole('textbox', { name: 'SQL editor', exact: true })
    .fill('SELECT 43;');
  await page.reload();
  await expect(page.locator('.code-input')).toHaveValue('SELECT 43;');
  await context.setOffline(false);
  await expect(page.locator('.query-tab .unsaved-dot')).toHaveAttribute(
    'title',
    /Uloženo v .*\.sql/,
  );
});

test('desktop and mobile layouts fit their viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: true });
  const editor = page.locator('.code-input');
  const result = page.locator('.result-table tbody td:nth-child(2)').first();
  await expect(editor).toHaveCSS('font-size', '14px');
  await expect(editor).toHaveCSS('line-height', '21px');
  await expect(result).toHaveCSS('font-size', '12px');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole('button', { name: 'Skrýt postranní panel', exact: true })
    .click();
  await expect(
    page.getByRole('textbox', { name: 'SQL editor', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: true });
  await expect(editor).toHaveCSS('font-size', '13px');
  await expect(editor).toHaveCSS('line-height', '19.5px');
  await expect(result).toHaveCSS('font-size', '11px');
  await expect(page.locator('.query-activity-count')).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
