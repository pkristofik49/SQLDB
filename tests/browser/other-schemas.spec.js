import { test, expect } from './fixtures';

async function mockOracle(page, schemas) {
  const profile = {
    id: 'schema-browser-test',
    name: 'Schema browser test',
    type: 'oracle',
    host: 'db.example.test',
    port: 1521,
    database: 'service',
    username: 'APP',
    readOnly: true,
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
        .click();
    },
  };
}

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
  const schema = page.getByRole('button', { name: 'Report & Co Schéma' });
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
  await page.getByRole('button', { name: 'EMPTY Schéma' }).click();
  await expect(
    page
      .locator('.other-schemas')
      .getByText('Databáze neobsahuje dostupné objekty.'),
  ).toBeVisible();
  await page.getByRole('button', { name: /Demo · E-shop SQLite/ }).click();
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
