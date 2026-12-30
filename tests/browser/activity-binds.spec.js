import { test, expect } from './fixtures';

test('a repeated view refresh opens its group beyond page one', async ({
  page,
}) => {
  const connected = page.waitForResponse((response) =>
    response.url().endsWith('/connections/demo-sqlite/connect'),
  );
  await page.goto('/');
  const { sessionId } = await (await connected).json();
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const refresh = page.getByRole('button', {
    name: 'Obnovit Pohledy ve schématu main',
    exact: true,
  });
  const bar = page.locator('.query-activity');
  await refresh.click();
  await expect(bar.locator('code')).toContainText('upper(type)=?');
  for (let i = 1; i <= 100; i++) {
    const result = await page.request.post(`/api/sessions/${sessionId}/query`, {
      data: { sql: `SELECT ${i}` },
    });
    expect(result.ok()).toBe(true);
  }
  await expect(bar.locator('code')).toContainText('SELECT 100');
  await refresh.click();
  await expect(bar.locator('code')).toContainText('upper(type)=?');
  await expect(bar.locator('.query-activity-rows')).toHaveText('Řádky 2');
  await bar.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('tr.selected .activity-row-count')).toHaveText(
    '2',
  );
  await expect(dialog.locator('.activity-run-rows')).toHaveText([
    /Řádky 2/,
    /Řádky 2/,
  ]);
  await expect(dialog.locator('.activity-detail-code')).toContainText(
    'upper(type)=?',
  );
  await expect(dialog.locator('.activity-detail-bindings')).toHaveText([
    /VIEW/,
    /VIEW/,
  ]);
});

test('one SQL group shows each execution with its own bind parameters', async ({
  page,
}) => {
  const connected = page.waitForResponse(
    (response) =>
      response.url().endsWith('/connections/demo-sqlite/connect') &&
      response.request().method() === 'POST',
  );
  await page.goto('/');
  const { sessionId } = await (await connected).json();
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  for (const name of ['customers', 'products']) {
    const result = await page.request.post(
      `/api/sessions/${sessionId}/details`,
      { data: { schema: 'main', name, type: 'TABLE', view: 'structure' } },
    );
    expect(result.ok()).toBe(true);
  }
  await page.locator('.query-activity').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('searchbox').fill('pragma_table_xinfo');
  const rows = dialog.locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('.activity-run-count')).toHaveText('2');
  await expect(dialog.locator('.activity-run')).toHaveCount(2);
  await expect(
    dialog.locator('.activity-detail-bindings').first(),
  ).toContainText('products');
  await expect(
    dialog.locator('.activity-detail-bindings').last(),
  ).toContainText('customers');
  await dialog.getByRole('searchbox').fill('customers');
  await dialog
    .locator('.activity-entry-sql')
    .filter({
      hasText: 'pragma_table_xinfo',
    })
    .click();
  await expect(dialog.locator('.activity-run')).toHaveCount(1);
  await expect(dialog.locator('.activity-detail-bindings')).toContainText(
    'customers',
  );
  await expect(dialog.locator('.activity-detail-code')).toHaveText(
    'SELECT * FROM pragma_table_xinfo(?)',
  );
  await expect(
    dialog.locator('.activity-detail-code .syntax-keyword'),
  ).toHaveText(['SELECT', 'FROM']);
  await page.screenshot({ path: 'test-results/activity-group-binds.png' });
});
