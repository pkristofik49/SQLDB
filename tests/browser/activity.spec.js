import { test, expect } from './fixtures';

test('activity shows zero, a limited count and no count on error', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const editor = page.locator('.code-input');
  const bar = page.locator('.query-activity');
  const count = bar.locator('.query-activity-rows');
  const run = async (sql) => {
    await editor.fill(sql);
    await editor.press('Control+Enter');
  };
  await run('SELECT 1 WHERE 0');
  await expect(count).toHaveText('Řádky 0');
  await run('SELECT 1 FROM customers a, customers b, customers c');
  await expect(count).toHaveText('Řádky >1 000');
  await run('SELECT * FROM missing_table');
  await expect(bar.locator('.query-activity-label')).toHaveText('Chyba SQL');
  await expect(count).toHaveCount(0);
});

test(
  'session window updates live, retains repeated ' +
    'SQL and loads history beyond the first ' +
    'page',
  async ({ page }) => {
    const connected = page.waitForResponse(
      (response) =>
        response.url().endsWith('/connections/demo-sqlite/connect') &&
        response.request().method() === 'POST',
    );
    await page.goto('/');
    const { sessionId } = await (await connected).json();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const field = page.locator('.query-activity');
    await field.click();
    const dialog = page.getByRole('dialog'),
      rows = dialog.locator('tbody tr');
    await dialog.getByRole('searchbox').fill('activity_history_repeat');
    await expect(rows).toHaveCount(0);
    const sql = 'SELECT 7 AS activity_history_repeat;';
    for (let i = 0; i < 2; i++)
      expect(
        (
          await page.request.post(`/api/sessions/${sessionId}/query`, {
            data: { sql },
          })
        ).ok(),
      ).toBe(true);
    await expect(rows).toHaveCount(1);
    await expect(rows.locator('.activity-run-count')).toHaveText('2');
    await rows.last().getByRole('button').click();
    const selected = await dialog
      .locator('.activity-history-detail h3')
      .first()
      .innerText();
    for (let i = 0; i < 103; i++)
      expect(
        (
          await page.request.post(`/api/sessions/${sessionId}/query`, {
            data: { sql },
          })
        ).ok(),
      ).toBe(true);
    await expect(rows).toHaveCount(1);
    await expect(rows.locator('.activity-run-count')).toHaveText('105');
    await expect(
      dialog.locator('.activity-history-detail h3').first(),
    ).toHaveText(selected);
    await expect(dialog.locator('.activity-run')).toHaveCount(105);
    await expect(dialog.locator('.activity-detail-code')).toHaveText(sql);
    await dialog.getByRole('button', { name: 'Zavřít', exact: true }).click();
    await field.click();
    await expect(rows).toHaveCount(1);
    await expect(dialog.locator('.activity-run')).toHaveCount(100);
    await dialog
      .getByRole('button', { name: 'Načíst starší spuštění', exact: true })
      .click();
    await expect(dialog.locator('.activity-run')).toHaveCount(105);
    await expect(
      dialog.getByRole('button', {
        name: 'Načíst starší spuštění',
        exact: true,
      }),
    ).toHaveCount(0);
    await page.screenshot({
      path: 'test-results/activity-history-desktop.png',
      fullPage: true,
    });
  },
);

test(
  'bottom status shows real user and metadata SQL ' +
    'with full text and binds in both ' +
    'languages',
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const field = page.locator('.query-activity');
    await expect(field.locator('.query-activity-label')).toHaveText(
      'Poslední SQL',
    );
    await expect(field.locator('.query-activity-source')).toHaveText(
      'Uživatelský dotaz',
    );
    await expect(field.locator('code')).toContainText('FROM customers');
    await page
      .getByRole('button', { name: 'Obnovit objekty', exact: true })
      .click();
    await expect(field.locator('code')).toContainText('sqlite_schema');
    await expect(field.locator('.query-activity-source')).toHaveText(
      'Interní SQL',
    );
    await page
      .getByRole('button', { name: 'customers', exact: true })
      .dblclick();
    await expect(field.locator('code')).toContainText('pragma_table_xinfo');
    await field.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('tbody tr')).not.toHaveCount(0);
    await expect(dialog.locator('th.activity-connection')).toHaveText(
      'Připojení',
    );
    await expect(
      dialog.locator('td.activity-connection').first(),
    ).toContainText('Demo');
    const size = await dialog.boundingBox();
    expect(size.width).toBeGreaterThan(1100);
    await expect(dialog.locator('.activity-detail-code')).toHaveText(
      'SELECT * FROM pragma_table_xinfo(?)',
    );
    await expect(dialog.locator('.activity-detail-bindings')).toContainText(
      'customers',
    );

    await expect(dialog.locator('tbody')).toContainText('FROM customers');
    await dialog.getByRole('searchbox').fill('pragma_table_xinfo');
    await expect(dialog.locator('tbody tr')).toHaveCount(1);
    await dialog.getByRole('searchbox').fill('no_such_statement');
    await expect(dialog.locator('tbody tr')).toHaveCount(0);
    await dialog.getByRole('searchbox').fill('');
    await expect(dialog.locator('tbody')).toContainText('PRAGMA foreign_keys');
    await dialog.getByRole('combobox').selectOption('user');
    await expect(dialog.locator('tbody')).not.toContainText(
      'pragma_table_xinfo',
    );
    await expect(dialog.locator('tbody')).toContainText('FROM customers');
    await dialog.getByRole('combobox').selectOption('all');
    await expect(dialog.locator('tbody')).toContainText('pragma_table_xinfo');
    await page.getByRole('button', { name: 'Zavřít', exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Jazyk', exact: true })
      .selectOption('en');
    await expect(field.locator('.query-activity-source')).toHaveText(
      'Internal SQL',
    );
    await expect(field.locator('.query-activity-label')).toHaveText('Last SQL');
    await expect(field.locator('.query-activity-rows')).toHaveText(/Rows \d+/);
    await page
      .getByRole('button', { name: 'Close object', exact: true })
      .click();
    await page.setViewportSize({ width: 1280, height: 720 });
    const box = await field.boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(720);
    const footer = await page.locator('.statusbar').boundingBox();
    expect(footer.y + footer.height).toBeLessThanOrEqual(720);
    await page.screenshot({
      path: 'test-results/activity-desktop.png',
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole('button', { name: 'Hide sidebar', exact: true })
      .click();
    await page.locator('.theme-picker select').selectOption('light');
    await expect(field).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const mobile = await field.boundingBox();
    expect(mobile.y + mobile.height).toBeLessThanOrEqual(844);
    await field.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(dialog.locator('th.activity-connection')).toHaveText(
      'Connection',
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: 'test-results/activity-mobile.png',
      fullPage: true,
    });
  },
);

test(
  'a native SQLite query remains visible while ' +
    'executing and status clears after ' +
    'cancellation',
  async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const field = page.locator('.query-activity');
    await expect(field.locator('.query-activity-label')).toHaveText(
      'Poslední SQL',
    );
    const sql =
      'WITH RECURSIVE live_status(n) AS (SELECT 1 UNION ALL SELECT ' +
      'n+1 FROM live_status) SELECT sum(n) FROM live_status;';
    await page
      .getByRole('textbox', { name: 'SQL editor', exact: true })
      .fill(sql);
    await page
      .getByRole('textbox', { name: 'SQL editor', exact: true })
      .press('F8');
    await expect(field.locator('.query-activity-label')).toHaveText(
      'Právě běží',
    );
    await expect(field.locator('code')).toHaveText(sql);
    await expect(field.locator('.query-activity-source')).toHaveText(
      'Uživatelský dotaz',
    );
    await expect
      .poll(async () =>
        Number(
          (await field.locator('.query-activity-duration').innerText()).replace(
            /\D/g,
            '',
          ),
        ),
      )
      .toBeGreaterThan(0);
    await page
      .getByRole('button', { name: 'Ukončit připojení', exact: true })
      .click();
    await expect(field.locator('code')).toHaveText(
      'Žádný SQL příkaz právě neběží.',
    );
    await expect(field.locator('.query-activity-label')).toHaveText(
      'Připraveno',
    );
    await field.click();
    await expect(
      page.getByRole('dialog').locator('.activity-detail-code'),
    ).toHaveText(sql);
    await expect(page.getByRole('dialog').locator('tbody')).toContainText(
      'Zrušeno',
    );
  },
);
