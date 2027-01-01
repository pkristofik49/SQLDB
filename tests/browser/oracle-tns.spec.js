import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from './fixtures';

const descriptor =
  '(DESCRIPTION=(ADDRESS=(PROTOCOL=TCPS)' +
  '(HOST=db.test)(PORT=2484))(CONNECT_DATA=(SERVICE_NAME=SERVICE)))';

async function expectNoScroll(dialog) {
  const overflow = await dialog.evaluate((el) => ({
    horizontal: el.scrollWidth - el.clientWidth,
    vertical: el.scrollHeight - el.clientHeight,
  }));
  expect(overflow).toEqual({ horizontal: 0, vertical: 0 });
  await expect(dialog.locator('button[type="submit"]')).toBeInViewport({
    ratio: 1,
  });
}

test('switching engines keeps the dialog and footer in place', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page.getByRole('button', { name: 'Nová databáze' }).click();
  const dialog = page.getByRole('dialog');
  const footer = dialog.locator('.modal-footer');
  const bounds = () =>
    Promise.all([dialog.boundingBox(), footer.boundingBox()]);
  for (const [width, height] of [
    [1280, 720],
    [1024, 600],
    [375, 812],
  ]) {
    await page.setViewportSize({ width, height });
    await dialog.locator('.database-engine select').selectOption('postgres');
    const initial = await bounds();
    await dialog.locator('.database-engine select').selectOption('oracle');
    expect(await bounds()).toEqual(initial);
    await dialog.getByLabel('Režim Oracle').selectOption('thick');
    await dialog.getByLabel('Způsob připojení Oracle').selectOption('tns');
    expect(await bounds()).toEqual(initial);
    await expectNoScroll(dialog);
    await dialog.locator('.database-engine select').selectOption('sqlite');
    expect(await bounds()).toEqual(initial);
    await expectNoScroll(dialog);
  }
  await page.keyboard.press('Escape');
});

test('connection forms fit without scrolling', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page
    .getByRole('button', { name: 'Nová databáze', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await page.setViewportSize({ width: 1024, height: 600 });
  await dialog.locator('.database-engine select').selectOption('sqlite');
  await expectNoScroll(dialog);
  await dialog.locator('.database-engine select').selectOption('postgres');
  await expectNoScroll(dialog);
  await dialog.locator('.database-engine select').selectOption('oracle');
  await expectNoScroll(dialog);
  await dialog.getByLabel('Režim Oracle').selectOption('thick');
  await expectNoScroll(dialog);
  await dialog.getByLabel('Způsob připojení Oracle').selectOption('tns');
  for (const [width, height] of [
    [1024, 600],
    [1280, 720],
    [375, 812],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `test-results/connection-${width}.png` });
    await expectNoScroll(dialog);
  }
  await dialog
    .getByRole('button', { name: /Nápověda.*Oracle Clientu/ })
    .click();
  await expect(dialog.locator(':popover-open')).toContainText('oci.dll');
  await page.keyboard.press('Escape');
  await expectNoScroll(dialog);
});

test('TNS aliases follow the selected client and propagate to proxies', async ({
  page,
}) => {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-tns-ui-'));
  const client = join(directory, 'instantclient');
  const admin = join(client, 'network', 'admin');
  const alternate = join(directory, 'alternate');
  for (const path of [admin, alternate]) mkdirSync(path, { recursive: true });
  writeFileSync(
    join(admin, 'tnsnames.ora'),
    `PROD_ALIAS = ${descriptor}\nREPORTS = ${descriptor}\n`,
    'utf8',
  );
  writeFileSync(
    join(alternate, 'tnsnames.ora'),
    `OTHER_ALIAS = ${descriptor}\n`,
    'utf8',
  );
  const name = `TNS test ${Date.now()}`;
  let database;
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('button', { name: 'Nová databáze', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Název databáze', { exact: true }).fill(name);
    await dialog.locator('.database-engine select').selectOption('oracle');
    await dialog
      .getByLabel('Režim Oracle', { exact: true })
      .selectOption('thick');
    await dialog
      .getByLabel('Složka knihoven Oracle Clientu', { exact: true })
      .fill(client);
    await dialog
      .getByLabel('Způsob připojení Oracle', { exact: true })
      .selectOption('tns');
    await expect(dialog.getByLabel('Server', { exact: true })).toHaveCount(0);
    await expect(
      dialog.getByLabel('Service name', { exact: true }),
    ).toHaveCount(0);
    await dialog
      .getByRole('button', { name: 'Načíst aliasy', exact: true })
      .click();
    await expect(dialog.locator('#oracle-tns-aliases option')).toHaveCount(2);
    await expect(dialog.locator('.tns-source')).toContainText(admin);
    await dialog
      .getByRole('combobox', { name: 'TNS alias', exact: true })
      .fill('PROD_ALIAS');
    await expect(dialog.locator('#oracle-tns-aliases option')).toHaveCount(2);
    await expect(dialog.locator('.tns-source')).toContainText(admin);
    await expectNoScroll(dialog);
    await page.screenshot({
      path: 'test-results/oracle-tns.png',
      fullPage: true,
    });
    await dialog.getByRole('button', { name: 'Uložit databázi' }).click();
    await expect(dialog).not.toBeVisible();
    const readTree = async () =>
      (await (await page.request.get('/api/databases')).json()).find(
        (item) => item.name === name,
      );
    database = await readTree();
    expect(database.oracleTnsAlias).toBe('PROD_ALIAS');
    expect(database.oracleClientLibDir).toBe(client);
    const group = page.locator(`[data-database-id="${database.id}"]`);
    await expect(group).not.toContainText('PROD_ALIAS');
    await group
      .getByRole('button', {
        name: `Přidat uživatele do ${name}`,
        exact: true,
      })
      .click();
    await dialog.getByLabel('Název uživatele / přístupu').fill('Gateway');
    await dialog
      .getByLabel('Uživatelské jméno', { exact: true })
      .fill('GATEWAY');
    await dialog.getByLabel('Uložit heslo', { exact: true }).check();
    await dialog.getByLabel('Heslo', { exact: true }).fill('tns-ui-secret');
    await dialog.getByRole('button', { name: 'Uložit uživatele' }).click();
    await expect(dialog).not.toBeVisible();
    await group
      .getByRole('button', {
        name: 'Přidat proxy schémata pro GATEWAY',
        exact: true,
      })
      .click();
    await dialog.getByLabel('Schémata — každé na samostatném řádku').fill('HR');
    await dialog.getByRole('button', { name: 'Přidat schémata' }).click();
    await expect(dialog).not.toBeVisible();
    const proxy = (await readTree()).users[0].proxies[0];
    expect(proxy.oracleTnsAlias).toBe('PROD_ALIAS');
    expect(proxy.hasSavedPassword).toBe(true);
    await page.route(
      `**/api/connections/${proxy.id}/connect`,
      async (route) => {
        const response = await page.request.post(
          '/api/connections/demo-sqlite/connect',
          { data: {} },
        );
        await route.fulfill({
          json: { ...(await response.json()), profile: proxy },
        });
      },
    );
    await group.locator('.proxy-connections .connection-select').dblclick();
    await expect(page.locator('.worksheet-binding')).toContainText(
      'GATEWAY[HR]@TNS: PROD_ALIAS',
    );

    const edit = group.getByRole('button', {
      name: `Upravit databázi ${name}`,
      exact: true,
    });
    await edit.click();
    await expect(
      dialog.getByLabel('Způsob připojení Oracle', { exact: true }),
    ).toHaveValue('tns');
    await expect(
      dialog.getByRole('combobox', { name: 'TNS alias', exact: true }),
    ).toHaveValue('PROD_ALIAS');
    // S005 locks technical fields until every account disconnects.
    const folder = dialog.getByLabel('Složka s tnsnames.ora', { exact: true });
    await expect(folder).toBeDisabled();
    await dialog.press('Escape');
    await expect(dialog).not.toBeVisible();
    await group
      .getByRole('button', {
        name: `Odpojit všechna spojení k databázi ${name}`,
      })
      .click();
    await expect(group.locator('.proxy-connections .live-dot')).toHaveCount(0);
    await edit.click();
    await expect(folder).toBeEnabled();
    await folder.fill(alternate);
    await dialog.getByRole('button', { name: 'Načíst aliasy' }).click();
    await expect(dialog.locator('#oracle-tns-aliases option')).toHaveCount(1);
    await expect(dialog.locator('#oracle-tns-aliases option')).toHaveAttribute(
      'value',
      'OTHER_ALIAS',
    );
    await dialog
      .getByRole('combobox', { name: 'TNS alias', exact: true })
      .fill('OTHER_ALIAS');
    await dialog.getByRole('button', { name: 'Uložit databázi' }).click();
    await expect(dialog).not.toBeVisible();
    const changed = (await readTree()).users[0].proxies[0];
    expect(changed.oracleTnsAlias).toBe('OTHER_ALIAS');
    expect(changed.oracleConfigDir).toBe(alternate);
    expect(changed.hasSavedPassword).toBe(false);
    await expect(group.locator('.proxy-connections .live-dot')).toHaveCount(0);
    await expect(page.locator('.run-button')).toBeDisabled();
    await page.reload();
    await expect(page.locator('.worksheet-binding')).toContainText(
      'GATEWAY[HR]',
    );
    await expect(page.locator('.run-button')).toBeDisabled();
  } finally {
    if (database)
      await page.request.delete(`/api/databases/${database.id}`, { data: {} });
    rmSync(directory, { recursive: true, force: true });
  }
});

test('missing TNS files report an error in the mobile English form', async ({
  page,
}) => {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-tns-empty-'));
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('combobox', { name: 'Jazyk', exact: true })
      .selectOption('en');
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole('button', { name: 'New database', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('.database-engine select').selectOption('oracle');
    await dialog
      .getByLabel('Oracle connection method', { exact: true })
      .selectOption('tns');
    await dialog
      .getByLabel('Directory with tnsnames.ora', { exact: true })
      .fill(directory);
    await dialog.getByRole('button', { name: 'Load aliases' }).click();
    await expect(dialog.getByRole('alert')).toContainText(
      'Could not read tnsnames.ora',
    );
    await expect(dialog.locator('#oracle-tns-aliases option')).toHaveCount(0);
    await expectNoScroll(dialog);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
