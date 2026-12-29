import { test, expect } from './fixtures';

test('database drag keeps its live session', async ({ page }) => {
  const groups = [];
  const profiles = await (await page.request.get('/api/connections')).json();
  const demo = profiles.find((item) => item.id === 'demo-sqlite');
  const databaseId = demo.databaseId;
  const databases = await (await page.request.get('/api/databases')).json();
  const originalGroup =
    databases.find((item) => item.id === databaseId).groupId || null;
  try {
    for (const prefix of ['Drag source', 'Drag target']) {
      const response = await page.request.post('/api/database-groups', {
        data: { name: `${prefix} ${Date.now()}` },
      });
      groups.push((await response.json()).group);
    }
    await page.request.patch(`/api/databases/${databaseId}/group`, {
      data: { groupId: groups[0].id },
    });
    const connected = page.waitForResponse((response) =>
      response.url().endsWith('/connections/demo-sqlite/connect'),
    );
    await page.goto('/');
    const { sessionId } = await (await connected).json();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('separator', { name: 'Poměr připojení a DB exploreru' })
      .press('End');
    const source = page.locator(`[data-database-id="${databaseId}"]`);
    const first = page.locator(`[data-group-id="${groups[0].id}"]`);
    const second = page.locator(`[data-group-id="${groups[1].id}"]`);
    const ungrouped = page.locator('[data-group-id="ungrouped"]');
    const sent = [];
    page.on('request', (request) => {
      if (
        request.method() === 'PATCH' &&
        request.url().endsWith(`/databases/${databaseId}/group`)
      )
        sent.push(request.postDataJSON().groupId);
    });
    await ungrouped.locator('.database-folder-toggle').click();
    await second.locator('.database-folder-toggle').click();
    await source
      .locator('.database-group-toggle')
      .dragTo(second.locator('.database-folder-heading'));
    await expect(
      second.locator(`[data-database-id="${databaseId}"]`),
    ).toHaveCount(1);
    await expect(source.locator('.database-icon')).toHaveAttribute(
      'data-type',
      'sqlite',
    );
    await expect(second.locator('.database-folder-toggle')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(sent).toEqual([groups[1].id]);
    await expect(source.locator('.connection-select .live-dot')).toHaveCount(1);
    const editor = page.getByRole('textbox', { name: 'SQL editor' });
    const query = page.waitForRequest((request) =>
      request.url().endsWith(`/sessions/${sessionId}/query`),
    );
    await editor.fill("SELECT 'drag keeps session' AS marker;");
    await editor.press('Control+Enter');
    await query;
    await expect(
      page.getByRole('cell', {
        name: 'drag keeps session',
        exact: true,
      }),
    ).toBeVisible();
    await source
      .locator('.database-group-toggle')
      .dragTo(ungrouped.locator('.database-folder-heading'));
    await expect(
      ungrouped.locator(`[data-database-id="${databaseId}"]`),
    ).toHaveCount(1);
    expect(sent).toEqual([groups[1].id, null]);
    await source
      .locator('.database-group-toggle')
      .dragTo(ungrouped.locator('.database-folder-heading'));
    expect(sent).toEqual([groups[1].id, null]);
    await page.route(`**/api/databases/${databaseId}/group`, (route) =>
      route.fulfill({ status: 400, json: { error: 'Move rejected' } }),
    );
    await source
      .locator('.database-group-toggle')
      .dragTo(first.locator('.database-folder-heading'));
    await expect(
      page.getByText('Move rejected', { exact: true }),
    ).toBeVisible();
    await expect(
      ungrouped.locator(`[data-database-id="${databaseId}"]`),
    ).toHaveCount(1);
    await expect(source.locator('.connection-select .live-dot')).toHaveCount(1);
    await page.unrouteAll({ behavior: 'wait' });
    await page.reload();
    await expect(
      ungrouped.locator(`[data-database-id="${databaseId}"]`),
    ).toHaveCount(1);
  } finally {
    await page.request.patch(`/api/databases/${databaseId}/group`, {
      data: { groupId: originalGroup },
    });
    for (const group of groups)
      await page.request.delete(`/api/database-groups/${group.id}`, {
        data: {},
      });
  }
});
