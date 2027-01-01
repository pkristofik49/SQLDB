import { test, expect } from './fixtures';

test('Oracle Server Output follows its worksheet and F9 batch', async ({
  page,
}) => {
  const profile = {
    id: 'output-test',
    name: 'Output test',
    type: 'oracle',
    username: 'TEST',
    host: 'db.test',
    port: 1521,
    database: 'DEMO',
    hasSavedPassword: true,
    readOnly: false,
    autoCommit: false,
  };
  const sent = [];
  await page.route('**/api/connections', async (route) => {
    const others = await (await route.fetch()).json();
    await route.fulfill({ json: [...others, profile] });
  });
  await page.route('**/connections/output-test/connect', async (route) => {
    const response = await page.request.post(
      '/api/connections/demo-sqlite/connect',
      { data: {} },
    );
    const { sessionId } = await response.json();
    await page.route('**/sessions/' + sessionId + '/query', async (req) => {
      const body = req.request().postDataJSON();
      sent.push(body);
      const dbmsOutput = { lines: ['  <line ' + sent.length + '>', ''] };
      if (body.sql.includes('FAIL'))
        return req.fulfill({
          status: 400,
          json: { error: 'ORA-test', dbmsOutput },
        });
      const query = body.sql.includes('SELECT');
      await req.fulfill({
        json: {
          columns: query ? [{ name: 'VALUE' }] : [],
          rows: query ? [[42]] : [],
          duration: 1,
          dbmsOutput: body.serverOutput ? dbmsOutput : undefined,
        },
      });
    });
    await route.fulfill({ json: { sessionId, profile } });
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const toggle = page.getByRole('switch', {
    name: 'Server Output',
    exact: true,
  });
  const tab = page.locator('.output-tab');
  const text = page.locator('.dbms-output pre');
  const editor = page.locator('.code-input');
  await expect(toggle).toHaveCount(0);
  await page
    .locator('.connection-select')
    .filter({ hasText: profile.name })
    .dblclick();
  await expect(toggle).not.toBeChecked();
  await expect(tab).toHaveCount(0);
  await page.setViewportSize({ width: 1100, height: 768 });
  await expect(toggle).toBeInViewport();
  const icon = page.locator('.transaction-controls .server-output');
  await expect(icon.locator('svg')).toBeVisible();
  await expect(icon).toHaveAttribute('title', /Server Output · Vypnuto/);
  await toggle.click();
  await expect(icon).toHaveAttribute('title', /Server Output · Zapnuto/);
  await expect(toggle).toBeChecked();
  await expect(page.locator('.transaction-controls')).toBeInViewport();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(tab).toHaveText('DBMS Output');
  await expect(
    page.locator('.results-panel header > button').nth(1),
  ).toContainText('Log příkazů');
  const line = "BEGIN DBMS_OUTPUT.PUT_LINE('OK'); END;";
  await editor.fill(line + '\n/\n' + line + '\n/');
  await editor.press('Control+Home');
  await editor.press('F9');
  await expect(text).toHaveText('  <line 1>\n\n  <line 2>\n');
  expect(sent.map((s) => s.serverOutput)).toEqual([true, true]);
  await page.screenshot({ path: 'test-results/server-output.png' });
  await page.locator('.new-tab-button').click();
  await expect(toggle).not.toBeChecked();
  await expect(tab).toHaveCount(0);
  await editor.fill('SELECT 42 FROM dual');
  await editor.press('F8');
  await expect(
    page.getByRole('cell', { name: '42', exact: true }),
  ).toBeVisible();
  expect(sent[2].serverOutput).toBeUndefined();
  await page.locator('.query-tab [role=tab]').first().click();
  await expect(toggle).toBeChecked();
  await expect(text).toContainText('<line 2>');
  await editor.fill("BEGIN DBMS_OUTPUT.PUT_LINE('FAIL'); END;");
  await editor.press('Control+Enter');
  await expect(page.locator('.query-error')).toContainText('ORA-test');
  await tab.click();
  await expect(text).toHaveText('  <line 4>\n');
  await page.getByRole('button', { name: 'Vymazat výstup' }).click();
  await expect(text).toHaveCount(0);
  await editor.fill('SELECT 42 FROM dual');
  await editor.press('Control+Enter');
  await expect(
    page.getByRole('cell', { name: '42', exact: true }),
  ).toBeVisible();
  await tab.click();
  await expect(text).toHaveText('  <line 5>\n');
  await toggle.press('Space');
  await expect(toggle).not.toBeChecked();
  await expect(tab).toHaveCount(0);
  await expect(
    page.getByRole('cell', { name: '42', exact: true }),
  ).toBeVisible();
});
