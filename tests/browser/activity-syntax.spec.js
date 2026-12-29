import { test, expect } from './fixtures';

test('activity highlights SQL safely in the footer, list and detail', async ({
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
  const sql =
    '-- activity syntax\nSELECT 42 AS value,\n' +
    "'<img src=x onerror=alert(1)>' AS markup;";
  const result = await page.request.post(`/api/sessions/${sessionId}/query`, {
    data: { sql },
  });
  expect(result.ok()).toBe(true);
  const field = page.locator('.query-activity');
  await expect(field.locator('.syntax-number')).toHaveText('42');
  await expect(field.locator('code')).toHaveText(sql);
  await field.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('searchbox').fill('activity syntax');
  const preview = dialog.locator('.activity-entry-sql code');
  const detail = dialog.locator('.activity-detail-code');
  await expect(preview).toHaveCount(1);
  await expect(preview.locator('.syntax-comment')).toHaveText(
    '-- activity syntax',
  );
  await expect(detail).toHaveText(sql);
  await expect(detail.locator('.syntax-keyword')).toHaveText([
    'SELECT',
    'AS',
    'AS',
  ]);
  await expect(detail.locator('.syntax-string')).toHaveText(
    "'<img src=x onerror=alert(1)>'",
  );
  await expect(dialog.locator('img')).toHaveCount(0);
  const token = detail.locator('.syntax-keyword').first();
  const dark = await token.evaluate((node) => getComputedStyle(node).color);
  await dialog.getByRole('button', { name: 'Zavřít', exact: true }).click();
  await page
    .getByRole('button', {
      name: 'Světlý režim',
      exact: true,
    })
    .click();
  await field.click();
  await expect(detail).toHaveText(sql);
  expect(await token.evaluate((node) => getComputedStyle(node).color)).not.toBe(
    dark,
  );
  await page.screenshot({ path: 'test-results/activity-syntax.png' });
  const snippets = [field.locator('code'), preview, detail.locator('code')];
  for (const snippet of snippets) {
    await expect(snippet).toHaveCSS('font-size', '14px');
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const snippet of snippets) {
    await expect(snippet).toHaveCSS('font-size', '13px');
  }
});
