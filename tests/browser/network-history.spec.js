import { test, expect } from './fixtures';

test('network shows local request data, clears and expires daily', async ({
  page,
}) => {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const panel = page.locator('.network-page');
  const rows = panel.locator('button.row');
  const detail = panel.locator('pre');
  const search = panel.getByRole('searchbox');
  const kind = panel.getByRole('combobox', { name: 'Typ volání' });
  async function open() {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await button('Network').click();
    await search.fill('/query');
  }
  await open();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('POST');
  await expect(rows.first()).toContainText('200');
  await expect(detail).toContainText('"rows"');
  await button('Hlavičky').click();
  const headers = panel.locator('.headers section');
  await expect(headers.first()).toContainText('content-type');
  await expect(headers.first()).toContainText('application/json');
  await expect(headers.last()).toContainText('cache-control');
  await button('Požadavek').click();
  await expect(detail).toContainText('"sql"');
  await search.fill('/connect');
  await rows
    .filter({ hasText: '/connect' })
    .filter({ hasText: 'POST' })
    .first()
    .click();
  await button('Odpověď').click();
  await expect(detail).toContainText('"sessionId": "••••••••"');
  await search.fill('');
  await panel.screenshot({ path: 'test-results/network.png' });
  await kind.selectOption('sse');
  await expect(rows.first()).toContainText('SSE');
  await kind.selectOption('');
  await open();
  await expect(rows).toHaveCount(2);
  await rows.last().click();
  await button('Hlavičky').click();
  await expect(headers.last()).toContainText('cache-control');
  await search.fill('');
  const grouped = panel.getByRole('checkbox', { name: 'Seskupit podle' });
  const groups = panel.locator('.network-group');
  await grouped.check();
  await expect(groups.filter({ hasText: 'POST' })).toHaveCount(1);
  await button('Sbalit vše').click();
  await expect(rows).toHaveCount(0);
  await button('Rozbalit vše').click();
  await panel.getByLabel('Sloupec seskupení').selectOption({ label: 'URL' });
  await search.fill('/query');
  await expect(groups).toHaveCount(1);
  await expect(groups.first()).toContainText('/query');
  await expect(groups.locator('b')).toHaveText('2');
  await groups.first().click();
  await expect(rows).toHaveCount(0);
  await groups.first().click();
  await expect(rows).toHaveCount(2);
  await rows.first().click();
  await button('Odpověď').click();
  await expect(detail).toContainText('"rows"');
  await grouped.uncheck();
  await expect(groups).toHaveCount(0);
  await page.clock.setFixedTime(new Date(Date.now() + 86400000));
  await open();
  await expect(rows).toHaveCount(1);
  await button('Vymazat síťovou historii').click();
  await page.locator('.action-dialog .primary').click();
  await expect(rows).toHaveCount(0);
  await open();
  await expect(rows).toHaveCount(1);
  await button('Historie SQL').click();
  await expect(panel).not.toBeVisible();
  await expect(page.locator('.history-page')).toBeVisible();
});
