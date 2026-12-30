import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from './fixtures';

test('compare schemas and individual objects across SQLite files', async ({
  page,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'sqldb-compare-'));
  const filename = join(dir, 'source.sqlite');
  const db = new DatabaseSync(filename);
  db.exec(
    'CREATE TABLE customers (id INTEGER, specialty TEXT);' +
      'CREATE TABLE source_only (id INTEGER);',
  );
  db.close();
  const response = await page.request.post('/api/connections', {
    data: { name: 'CompareTest', type: 'sqlite', filename, readOnly: true },
  });
  const profile = await response.json();
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .locator('.connection-select')
      .filter({ hasText: 'CompareTest' })
      .click();
    await expect(page.locator('.worksheet-binding')).toContainText(
      'CompareTest',
    );
    await page.locator('.compare-open').click();
    const pane = page.locator('.comparison');
    const run = pane.getByRole('button', { name: 'Porovnat', exact: true });
    await expect(run).toBeEnabled();
    await run.click();
    await expect(pane.locator('tr.different')).toContainText('customers');
    await expect(pane.locator('tr.missingTarget')).toContainText('source_only');
    await expect(pane.locator('tr.missingSource').first()).toBeVisible();
    await pane.locator('tr.different').click();
    const modal = page.getByRole('dialog');
    await expect(modal.locator('.source')).toContainText('specialty');
    await expect(modal.locator('.target')).toContainText('email');
    await page.keyboard.press('Escape');
    await pane.locator('tr.missingTarget').click();
    await expect(modal.locator('.source')).toContainText('source_only');
    await expect(modal.locator('.target')).toContainText('není dostupný');
    await page.keyboard.press('Escape');
    await pane.getByText('Změnit nastavení').click();
    await pane.getByText('Porovnat objekty').click();
    await pane.getByLabel('Struktura sloupců').check();
    await pane.locator('.source input').fill('source_only');
    await pane.locator('.target input').fill('products');
    await run.click();
    await pane.locator('tr.different').click();
    await expect(modal.locator('.source')).toContainText('source_only');
    await expect(modal.locator('.target')).toContainText('products');
    await expect(modal.locator('.target .changed').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('.query-tab').first().getByRole('tab').click();
    await page.getByRole('tab', { name: 'Porovnání' }).click();
    await expect(pane.locator('tr.different')).toBeVisible();
  } finally {
    await page.request.delete('/api/connections/' + profile.id, { data: {} });
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('compare Oracle schemas, filters, errors and side-by-side DDL', async ({
  page,
}) => {
  const profile = {
    id: 'compare-ora',
    name: 'Reports',
    username: 'DEV',
    type: 'oracle',
    host: 'db.test',
    port: 1521,
    database: 'ORCL',
    readOnly: true,
    hasSavedPassword: true,
  };
  let requests = 0;
  let hold;
  await page.route('**/api/connections', async (route) => {
    const data = await (await route.fetch()).json();
    await route.fulfill({ json: [...data, profile] });
  });
  await page.route('**/connections/compare-ora/connect', async (route) => {
    const session = await page.request.post(
      '/api/connections/demo-sqlite/connect',
      { data: {} },
    );
    const { sessionId } = await session.json();
    const base = '**/sessions/' + sessionId;
    await page.route(base + '/schemas*', (r) =>
      r.fulfill({ json: ['DEV', 'PROD'] }),
    );
    await page.route(base + '/objects*', (r) => {
      const schema =
        new URL(r.request().url()).searchParams.get('schema') || 'DEV';
      const names = [
        'INVOICES',
        'ARCHIVE',
        'PAYMENTS',
        'TMP_LOG',
        schema === 'DEV' ? 'NEW_SALES' : 'OLD_SALES',
      ];
      return r.fulfill({
        json: names.map((name) => ({
          schema,
          name,
          type: 'TABLE',
        })),
      });
    });
    await page.route(base + '/compare', async (r) => {
      requests++;
      if (hold) await hold;
      const { schema, names } = r.request().postDataJSON();
      const json = names.map((name) => {
        if (name === 'ARCHIVE' && schema === 'DEV')
          return { error: 'ORA-01031' };
        const changed = schema === 'DEV' && name === 'INVOICES';
        return {
          definition: [
            'CREATE TABLE "' + schema + '"."' + name + '" (',
            '  ID NUMBER PRIMARY KEY,',
            '  CUSTOMER_ID NUMBER,',
            changed ? '  TOTAL NUMBER(12,2),' : '  TOTAL NUMBER(8,2),',
            ...(changed ? ['  TAX NUMBER(8,2),'] : []),
            '  CREATED_AT DATE DEFAULT SYSDATE',
            ');',
          ].join('\n'),
        };
      });
      return r.fulfill({ json });
    });
    await route.fulfill({ json: { sessionId, profile } });
  });
  await page.setViewportSize({ width: 1550, height: 950 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page
    .locator('.connection-select')
    .filter({ hasText: 'Reports' })
    .click();
  await expect(page.locator('.worksheet-binding')).toContainText('Reports');
  await page.locator('.compare-open').click();
  const pane = page.locator('.comparison');
  await pane.locator('.target select').last().selectOption('PROD');
  await pane.getByLabel('Vynechat názvy').fill('TMP_*');
  await page.screenshot({ path: 'test-results/compare-form.png' });
  await pane.getByRole('button', { name: 'Porovnat', exact: true }).click();
  await expect(pane.locator('tr.different')).toContainText('INVOICES');
  await expect(pane.locator('tr.failed')).toContainText('ARCHIVE');
  await expect(pane.locator('tbody tr')).toHaveCount(4);
  await page.screenshot({ path: 'test-results/compare-results.png' });
  await pane.locator('tr.different').click();
  const modal = page.getByRole('dialog');
  await expect(modal.locator('section').first()).toContainText('PROD');
  await expect(modal.locator('.target .changed').first()).toContainText('8,2');
  await expect(modal.locator('.source .changed').first()).toContainText('12,2');
  await page.screenshot({ path: 'test-results/compare-diff.png' });
  await page.keyboard.press('Escape');
  await pane.locator('tr.failed').click();
  await expect(modal).toContainText('ORA-01031');
  await page.keyboard.press('Escape');
  await pane.getByRole('button', { name: /Shodné/ }).click();
  await expect(pane.locator('tbody tr')).toContainText('PAYMENTS');
  await pane.getByText('Změnit nastavení').click();
  await pane.getByLabel('Pouze názvy a typy').check();
  const before = requests;
  const run = pane.getByRole('button', { name: 'Porovnat', exact: true });
  await run.click();
  await expect(pane.locator('tr.both')).toHaveCount(3);
  expect(requests).toBe(before);
  await pane.getByText('Změnit nastavení').click();
  await pane.getByLabel('Definice (DDL)').check();
  let release;
  hold = new Promise((resolve) => (release = resolve));
  await run.click();
  await expect.poll(() => requests).toBe(before + 1);
  await page.locator('.query-tab').first().getByRole('tab').click();
  await expect(pane).toBeHidden();
  await page.getByRole('tab', { name: 'Porovnání' }).click();
  await pane.locator('.compare-progress button').click();
  release();
  await expect(pane.getByRole('alert')).toContainText('zastaveno');
  expect(requests).toBe(before + 1);
  await page.locator('.theme-toggle').click();
  await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
  await pane.getByText('Compare objects', { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(
    pane.getByRole('button', { name: 'Compare', exact: true }),
  ).toBeInViewport();
  await page.screenshot({ path: 'test-results/compare-mobile.png' });
});
