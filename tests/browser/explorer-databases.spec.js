import { test, expect } from './fixtures';

test('explorer merges schemas and keeps object sessions', async ({ page }) => {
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
    // Keep a real SQLite session for detail and preview requests.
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
    const root = (profile) => `**/sessions/${sessions.get(profile.id)}`;
    await page.route(root(user) + '/objects', (route) =>
      route.fulfill({ json: [] }),
    );
    await page.route(root(reader) + '/objects', (route) =>
      route.fulfill({
        json: [{ schema: 'ITFFOS_OWN', name: 'DOCS', type: 'VIEW' }],
      }),
    );
    const lists = [];
    for (const profile of [user, proxy, reader]) {
      await page.route(root(profile) + '/schemas', (route) => {
        lists.push(profile.id);
        const names = ['main', 'ITFFOS_OWN', 'REPORTS'];
        if (profile === proxy) names.push('SALES_ONLY');
        return route.fulfill({ json: names });
      });
      await page.route(root(profile) + '/objects?schema=REPORTS', (route) => {
        const item = { schema: 'REPORTS', type: 'TABLE', name: 'COMMON' };
        const json = [item];
        if (profile === reader) json.push({ ...item, name: 'EXTRA' });
        return route.fulfill({ json });
      });
    }
    await picker.selectOption(database.id);
    const schemas = pane.locator('.database-tree > .schema-group');
    await expect(
      pane.locator('.database-tree .schema-heading strong'),
    ).toHaveText(['main', 'ITFFOS_OWN', 'Ostatní schémata']);
    await expect(pane).not.toContainText('GATEWAY');
    await expect(pane.locator('.schema-message')).toHaveCount(0);
    await pane.screenshot({ path: 'test-results/explorer-schemas.png' });
    const other = pane.locator('.other-schemas');
    const folder = other.getByRole('button', { name: 'Ostatní schémata' });
    expect(lists).toHaveLength(0);
    await folder.click();
    await expect.poll(() => lists.length).toBe(3);
    await expect(other.locator('.schema-group strong')).toHaveText([
      'REPORTS',
      'SALES_ONLY',
    ]);
    await other.getByRole('button', { name: 'REPORTS', exact: true }).click();
    await other.getByRole('button', { name: 'Tabulky 2' }).click();
    await expect(other.locator('.object-item')).toHaveText(['COMMON', 'EXTRA']);
    const refreshed = [];
    await page.route('**/objects?schema=REPORTS&type=TABLE', (route) => {
      const session = route.request().url().split('/').at(-2);
      refreshed.push(session);
      return route.fulfill({
        json: [{ schema: 'REPORTS', name: 'FRESH', type: 'TABLE' }],
      });
    });
    await other
      .getByRole('button', { name: 'Obnovit Tabulky ve schématu REPORTS' })
      .click();
    await expect(other.locator('.object-item')).toHaveText(['FRESH']);
    expect(refreshed.sort()).toEqual([...sessions.values()].sort());
    expect(lists).toHaveLength(3);
    await folder.click();
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    const branch = schemas.first();
    await branch.locator('.schema-heading').click();
    const tableGroup = branch.locator('.object-group-heading').first();
    await tableGroup.click();
    const customers = branch.getByRole('button', {
      name: 'customers',
      exact: true,
    });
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
    await customers.press('ArrowRight');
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
    await page.locator('.connection-tab').first().click();
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    await expect(picker).toHaveValue(database.id);
    await pane.getByRole('button', { name: 'Obnovit objekty' }).click();
    await expect.poll(() => loads.length).toBe(7);
    expect(loads.slice(-3).sort()).toEqual([...sessions.values()].sort());
    await group.locator('.account-disconnect').first().click();
    await expect(schemas).toHaveCount(2);
    await expect(branch).toBeVisible();
    await group.locator('.database-disconnect').click();
    await expect(picker).toHaveValue(demoId);
    await expect(picker.locator('option')).toHaveCount(1);
    await expect(
      pane.getByRole('button', { name: 'customers', exact: true }),
    ).toBeVisible();
    await group.locator('.account-connect').first().click();
    await expect(group.locator('.live-dot')).toHaveCount(1);
    await expect(picker).toHaveValue(demoId);
    await group.locator('.connection-select').first().dblclick();
    await expect(picker).toHaveValue(database.id);
    await expect(schemas).toHaveCount(1);
    await group.locator('.database-disconnect').click();
    await page.locator('.connection-tab').first().click();
    await page.locator('.worksheet-disconnect').click();
    await expect(picker).toBeDisabled();
    await expect(schemas).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/databases/${database.id}`, { data: {} });
  }
});
