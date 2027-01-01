import { test, expect } from './fixtures';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('disconnect settles only listed worksheets and stops on failure', async ({
  page,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'sqldb-disconnect-'));
  const filename = join(dir, 'test.sqlite');
  const db = new DatabaseSync(filename);
  db.exec('CREATE TABLE marker (n INTEGER)');
  const name = 'Disconnect test';
  const response = await page.request.post('/api/connections', {
    data: {
      type: 'sqlite',
      filename,
      name,
      readOnly: false,
      autoCommit: false,
    },
  });
  const profile = await response.json();
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const account = page
      .locator('.connection-select')
      .filter({ hasText: name });
    await account.dblclick();
    const close = page.locator('.worksheet-disconnect');
    const dialog = page.locator('dialog[open]:has(.pending-transactions)');
    const execute = async (sql) => {
      await expect(page.locator('.worksheet-binding')).toContainText(name);
      await expect(close).toBeEnabled();
      const editor = page.locator('.code-input');
      await editor.fill(sql);
      await expect(page.locator('.run-button')).toBeEnabled();
      const wait = page.waitForResponse('**/sessions/*/query');
      await editor.press('F8');
      expect((await (await wait).json()).transactionActive).toBe(true);
    };
    await execute('INSERT INTO marker VALUES (1)');
    await page.locator('.new-tab-button').click();
    await execute('BEGIN');
    await close.click();
    await expect(dialog.locator('li')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(close).toBeEnabled();
    const all = page
      .locator('.database-group')
      .filter({ hasText: name })
      .locator('.database-disconnect');
    await all.click();
    await expect(dialog.locator('li')).toHaveCount(2);
    await page.route(
      '**/sessions/*/query',
      (route) =>
        route.fulfill({ status: 400, json: { error: 'Commit failed' } }),
      { times: 1 },
    );
    await dialog.getByText('Commit', { exact: true }).click();
    const alert = page.locator('.global-error');
    await expect(alert).toContainText('Commit failed');
    await expect(alert.locator('button')).toHaveCount(1);
    await expect(close).toBeEnabled();
    await all.click();
    await dialog.getByText('Commit', { exact: true }).click();
    await expect(close).toHaveCount(0);
    await account.dblclick();
    await execute('INSERT INTO marker VALUES (2)');
    await close.click();
    await dialog.getByText('Rollback', { exact: true }).click();
    await expect(close).toHaveCount(0);
    expect(db.prepare('SELECT n FROM marker').all()).toEqual([{ n: 1 }]);
  } finally {
    db.close();
    await page.request.delete('/api/connections/' + profile.id, { data: {} });
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('global retry repeats only a failed history read', async ({ page }) => {
  const calls = [];
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith('/api/') && !path.includes('/worksheet-files/'))
      calls.push(path);
  });
  await page.route(
    '**/api/history',
    (route) =>
      route.fulfill({ status: 500, json: { error: 'History failed' } }),
    { times: 1 },
  );
  await page.goto('/');
  const alert = page.locator('.global-error');
  await expect(alert).toContainText('History failed');
  calls.length = 0;
  const wait = page.waitForResponse('**/api/history');
  await alert.locator('button').first().click();
  await wait;
  await expect(alert).toHaveCount(0);
  expect(calls).toEqual(['/api/history']);
});

test('cancel query targets one statement and stops F9', async ({ page }) => {
  const profile = {
    id: 'cancel-test',
    type: 'postgres',
    name: 'Cancel test',
    username: 'test',
    host: 'db.test',
    port: 5432,
    database: 'demo',
    hasSavedPassword: true,
  };
  await page.route('**/api/connections', async (route) => {
    const rows = await (await route.fetch()).json();
    await route.fulfill({ json: [...rows, profile] });
  });
  let sessionId;
  await page.route('**/connections/cancel-test/connect', async (route) => {
    const response = await page.request.post(
      '/api/connections/demo-sqlite/connect',
      { data: {} },
    );
    sessionId = (await response.json()).sessionId;
    await route.fulfill({ json: { sessionId, profile } });
  });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page
    .locator('.connection-select')
    .filter({ hasText: profile.name })
    .dblclick();
  await expect(page.locator('.worksheet-binding')).toContainText(profile.name);
  const path = '**/sessions/' + sessionId;
  let pending;
  const statements = [];
  await page.route(path + '/query', (route) => {
    statements.push(route.request().postDataJSON());
    pending = route;
  });
  await page.route(path + '/cancel', async (route) => {
    const { worksheetId, queryId } = statements[0];
    expect(queryId).toBeTruthy();
    expect(route.request().postDataJSON()).toEqual({ worksheetId, queryId });
    await route.fulfill({ json: { requested: true } });
    await pending.fulfill({ status: 400, json: { error: 'Cancelled' } });
  });
  const editor = page.locator('.code-input');
  await page.getByRole('switch', { name: 'Zastavit při chybě' }).uncheck();
  await editor.fill('SELECT 1;\nSELECT 2;');
  await editor.press('Control+Home');
  await editor.press('F9');
  await expect.poll(() => statements.length).toBe(1);
  await page.getByRole('button', { name: 'Zastavit dotaz' }).click();
  await expect(page.locator('.query-error')).toContainText('Cancelled');
  await expect(page.locator('.worksheet-disconnect')).toBeEnabled();
  expect(statements).toHaveLength(1);
});
