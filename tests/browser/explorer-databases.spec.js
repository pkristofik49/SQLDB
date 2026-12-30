import { test, expect } from './fixtures';

test('explorer groups sessions and isolates their objects', async ({
  page,
}) => {
  const post = async (path, data) => {
    const result = await page.request.post('/api/' + path, { data });
    expect(result.ok()).toBe(true);
    return result.json();
  };
  const { database } = await post('databases', {
    name: 'Reporting ' + Date.now(),
    type: 'oracle',
    host: 'db.test',
    database: 'SERVICE',
  });
  try {
    const users = `databases/${database.id}/users`;
    const { profile: user } = await post(users, {
      username: 'GATEWAY',
      password: 'test-password',
      savePassword: true,
    });
    const {
      profiles: [proxy],
    } = await post(`connections/${user.id}/proxies`, { schemas: ['SALES'] });
    const { profile: reader } = await post(users, {
      username: 'READER',
      password: 'test-password',
      savePassword: true,
    });
    // Each login gets a distinct live SQLite session with identical objects.
    const sessions = new Map();
    for (const profile of [user, proxy, reader]) {
      await page.route(
        `**/connections/${profile.id}/connect`,
        async (route) => {
          const { sessionId } = await post(
            'connections/demo-sqlite/connect',
            {},
          );
          sessions.set(profile.id, sessionId);
          await route.fulfill({ json: { sessionId, profile } });
        },
      );
    }
    const loads = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/objects'))
        loads.push(request.url().split('/').at(-2));
    });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const pane = page.locator('.explorer-pane');
    const picker = pane.getByRole('combobox', {
      name: 'Databáze v průzkumníku',
    });
    const demoId = await picker.inputValue();
    await expect(picker.locator('option')).toHaveCount(1);
    const group = page.locator(`[data-database-id="${database.id}"]`);
    await group.locator('.database-connect').click();
    await expect(group.locator('.live-dot')).toHaveCount(3);
    await expect(picker.locator('option')).toHaveCount(2);
    await expect(picker).toHaveValue(demoId);
    await expect(picker.locator('option').first()).toHaveAttribute(
      'value',
      demoId,
    );
    expect(loads).toHaveLength(1);
    await picker.selectOption(database.id);
    const accounts = pane.locator('.explorer-account');
    await expect(accounts).toHaveCount(3);
    await expect(pane.locator('.account-heading')).toHaveText([
      'GATEWAY',
      'GATEWAY[SALES]',
      'READER',
    ]);
    await expect(pane.locator('.other-schemas')).toHaveCount(3);
    await pane.screenshot({ path: 'test-results/explorer-accounts.png' });
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    const branch = pane.locator(`[data-account-id="${proxy.id}"]`);
    const tableGroup = branch.locator('.object-group-heading').first();
    await tableGroup.click();
    const customers = branch.getByRole('button', { name: 'customers' });
    await expect(customers).toBeVisible();
    await expect(pane.locator('[title="main.customers"]')).toHaveCount(1);
    await picker.selectOption(demoId);
    await picker.selectOption(database.id);
    await expect(customers).toBeVisible();
    expect(loads).toHaveLength(4);
    const session = sessions.get(proxy.id);
    const fromProxy = (path) =>
      page.waitForRequest((request) =>
        request.url().endsWith(`/sessions/${session}/${path}`),
      );
    const detail = fromProxy('details');
    await customers.click();
    await detail;
    await expect(page.locator('.structure-table')).toBeVisible();
    await expect(pane.locator('.object-item.selected')).toHaveCount(1);
    const query = fromProxy('query');
    await page.getByRole('button', { name: 'Zobrazit data' }).click();
    await query;
    await expect(page.locator('.worksheet-binding')).toContainText(
      'GATEWAY[SALES]',
    );
    await expect(
      page.getByRole('cell', { name: 'Anna Nováková' }),
    ).toBeVisible();
    await page.locator('.query-tab [role=tab]').first().click();
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    await expect(picker).toHaveValue(database.id);
    await pane.getByRole('button', { name: 'Obnovit objekty' }).click();
    await expect.poll(() => loads.length).toBe(7);
    expect(loads.slice(-3).sort()).toEqual([...sessions.values()].sort());
    await group.locator('.account-disconnect').first().click();
    await expect(accounts).toHaveCount(2);
    await expect(branch).toBeVisible();
    await group.locator('.database-disconnect').click();
    await expect(picker).toHaveValue(demoId);
    await expect(picker.locator('option')).toHaveCount(1);
    await expect(pane.getByRole('button', { name: 'customers' })).toBeVisible();
    await group.locator('.account-connect').first().click();
    await expect(group.locator('.live-dot')).toHaveCount(1);
    await expect(picker).toHaveValue(demoId);
    await group.locator('.connection-select').first().click();
    await expect(picker).toHaveValue(database.id);
    await expect(accounts).toHaveCount(1);
    await group.locator('.database-disconnect').click();
    await page.locator('.query-tab [role=tab]').first().click();
    await page.locator('.worksheet-disconnect').click();
    await expect(picker).toBeDisabled();
    await expect(accounts).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/databases/${database.id}`, { data: {} });
  }
});
