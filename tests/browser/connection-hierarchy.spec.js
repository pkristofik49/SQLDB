import { test, expect } from './fixtures';

async function expectAlignedAccounts(group) {
  const plugs = group.locator('.connection-toggle');
  await expect(plugs).toHaveCount(5);
  const positions = await plugs.evaluateAll((buttons) =>
    buttons.map((button) => button.getBoundingClientRect().right),
  );
  expect(new Set(positions).size).toBe(1);
  const rows = group.locator('.connection-select');
  await expect(rows).toHaveCount(4);
  for (const selector of ['svg:first-child', '.connection-label']) {
    const offsets = await rows
      .locator(selector)
      .evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().left),
      );
    expect(offsets).toHaveLength(4);
    expect(new Set(offsets).size).toBe(1);
  }
}

test('database, users and Oracle proxy schemas form a saved tree', async ({
  page,
}) => {
  const name = `Hierarchy ${Date.now()}`;
  let database;
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('button', { name: 'Nová databáze', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Název databáze', { exact: true }).fill(name);
    await dialog.locator('.database-engine select').selectOption('oracle');
    await dialog.getByLabel('Server', { exact: true }).fill('db.test');
    await dialog.getByLabel('Service name', { exact: true }).fill('SERVICE');
    await expect(
      dialog.getByLabel('Uživatelské jméno', { exact: true }),
    ).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Uložit databázi' }).click();
    await expect(dialog).not.toBeVisible();
    const readTree = async () =>
      (await (await page.request.get('/api/databases')).json()).find(
        (item) => item.name === name,
      );
    database = await readTree();
    expect(database.users).toHaveLength(0);
    const group = page.locator(`[data-database-id="${database.id}"]`);
    for (const username of ['READER', 'GATEWAY']) {
      await group
        .getByRole('button', {
          name: `Přidat uživatele do ${name}`,
          exact: true,
        })
        .click();
      await dialog.getByLabel('Název uživatele / přístupu').fill(username);
      await dialog
        .getByLabel('Uživatelské jméno', { exact: true })
        .fill(username);
      await expect(dialog.getByLabel('Server', { exact: true })).toHaveCount(0);
      if (username === 'GATEWAY') {
        await dialog.getByLabel('Uložit heslo', { exact: true }).check();
        await dialog
          .getByLabel('Heslo', { exact: true })
          .fill('hierarchy-password-canary');
      }
      await dialog.getByRole('button', { name: 'Uložit uživatele' }).click();
      await expect(dialog).not.toBeVisible();
    }
    await group
      .getByRole('button', {
        name: 'Přidat proxy schémata pro GATEWAY',
        exact: true,
      })
      .click();
    await dialog
      .getByLabel('Schémata — každé na samostatném řádku')
      .fill('HR\nSALES');
    await dialog.getByRole('button', { name: 'Přidat schémata' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      group.locator('.proxy-connections .connection-select'),
    ).toHaveCount(2);
    const toggle = group.getByRole('button', {
      name: 'Rozbalit nebo sbalit proxy schémata uživatele GATEWAY',
      exact: true,
    });
    await toggle.click();
    await expect(group.locator('.proxy-connections')).toHaveCount(0);
    const list = page.getByRole('button', {
      name: 'Zobrazit seznam připojení',
    });
    const tree = page.getByRole('button', {
      name: 'Zobrazit strom připojení',
    });
    const color = (selector) =>
      group
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).color);
    const iconColor = await color('.database-group-toggle .database-icon');
    const nameColor = await color('.database-group-toggle strong');
    await list.click();
    const icons = group.locator('.connection-select .database-icon');
    await expect(icons).toHaveCount(4);
    for (const icon of await icons.all())
      await expect(icon).toHaveCSS('color', iconColor);
    for (const label of await group.locator('.database-name').all())
      await expect(label).toHaveCSS('color', nameColor);
    await expect(page.locator('.database-folder-heading')).toHaveCount(0);
    await expect(group.locator('.connection-label').first()).toHaveCSS(
      'white-space',
      'normal',
    );
    await expect(group.locator('.connection-label')).toHaveText([
      `${name} · GATEWAY`,
      `${name} · GATEWAY[HR]`,
      `${name} · GATEWAY[SALES]`,
      `${name} · READER`,
    ]);
    await tree.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(
      group.locator('.proxy-connections .connection-select'),
    ).toHaveCount(2);
    await expectAlignedAccounts(group);
    await expect(group.locator('.connection-label')).toHaveText([
      'GATEWAY',
      'GATEWAY[HR]',
      'GATEWAY[SALES]',
      'READER',
    ]);
    await page.screenshot({
      path: 'test-results/connection-hierarchy.png',
      fullPage: true,
    });
    database = await readTree();
    expect(database.users).toHaveLength(2);
    const user = database.users.find((item) => item.username === 'GATEWAY');
    expect(user.proxies.map((item) => item.proxySchema)).toEqual([
      'HR',
      'SALES',
    ]);
    expect(user.proxies.every((item) => item.hasSavedPassword)).toBe(true);
    expect(JSON.stringify(database)).not.toContain('password-canary');
    expect(
      await page.evaluate(() => JSON.stringify(localStorage)),
    ).not.toContain('password-canary');
    const sessions = [];
    await page.route('**/api/connections/*/connect', async (route) => {
      const id = route.request().url().split('/').at(-2);
      const profile = user.proxies.find((item) => item.id === id);
      if (!profile) return route.continue();
      expect(route.request().postDataJSON()).toEqual({});
      const response = await page.request.post(
        '/api/connections/demo-sqlite/connect',
        { data: {} },
      );
      const connection = await response.json();
      sessions.push(connection.sessionId);
      await route.fulfill({ json: { ...connection, profile } });
    });
    for (const schema of ['HR', 'SALES']) {
      if (schema === 'SALES') await list.click();
      const proxy = group
        .locator('.connection-select')
        .filter({ hasText: schema });
      const count = sessions.length;
      const binding = page.locator('.worksheet-binding');
      const original = await binding.innerText();
      await proxy.click();
      await expect(proxy).toHaveAttribute('aria-pressed', 'true');
      await expect(binding).toHaveText(original, { useInnerText: true });
      expect(sessions).toHaveLength(count);
      await proxy.dblclick();
      await expect.poll(() => sessions.length).toBe(count + 1);
      await expect(page.locator('.worksheet-binding')).toContainText(
        `GATEWAY[${schema}]`,
      );
      const editor = page.getByRole('textbox', { name: 'SQL editor' });
      await editor.fill(`SELECT '${schema}' AS marker;`);
      await editor.press('Control+Enter');
      await expect(
        page.getByRole('cell', { name: schema, exact: true }),
      ).toBeVisible();
    }
    expect(new Set(sessions).size).toBe(2);
    await tree.click();
    await expect(
      group.locator('.proxy-connections [aria-pressed=true]'),
    ).toContainText('SALES');
    await expect(group.locator('.proxy-connections .live-dot')).toHaveCount(2);
    await group.locator('.database-group-toggle').click();
    const disconnect = group.getByRole('button', {
      name: `Odpojit všechna spojení k databázi ${name}`,
    });
    await expect(disconnect).toBeEnabled();
    await disconnect.click();
    await expect(group.locator('.database-connect')).toBeEnabled();
    await expect(page.locator('.toast-message')).toContainText(
      'odpojeno 2 spojení',
    );
    for (const id of sessions) {
      const response = await page.request.get(`/api/sessions/${id}/objects`);
      expect(response.status()).toBe(410);
    }
    await expect(page.locator('.worksheet-binding')).toContainText('Odpojeno');
    await expect(page.locator('.code-input')).toHaveValue(
      "SELECT 'SALES' AS marker;",
    );
    await expect(page.locator('.connection-select .live-dot')).toHaveCount(1);
    await page.reload();

    await expect(
      group.locator('.proxy-connections .connection-select'),
    ).toHaveCount(2);
    await expect(page.locator('.worksheet-binding')).toContainText(
      'GATEWAY[SALES]',
    );
    await expect(page.locator('.run-button')).toBeEnabled();
    await page.locator('.run-button').click();
    const confirmation = page.getByRole('dialog');
    await expect(confirmation).toContainText('GATEWAY[SALES]');
    await confirmation.getByRole('button', { name: 'Ano' }).click();
    await expect(page.getByRole('cell', { name: 'SALES' })).toBeVisible();
  } finally {
    if (database)
      await page.request.delete(`/api/databases/${database.id}`, { data: {} });
  }
});

test('Oracle user dialog creates and updates proxy schemas', async ({
  page,
}) => {
  const name = `Proxy list ${Date.now()}`;
  const response = await page.request.post('/api/databases', {
    data: { name, type: 'oracle', host: 'db.test', database: 'SERVICE' },
  });
  const { database } = await response.json();
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const group = page.locator(`[data-database-id="${database.id}"]`);
    const button = (name) => group.getByRole('button', { name, exact: true });
    await button('Přidat uživatele do ' + name).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Název uživatele / přístupu').fill('Gateway');
    await dialog.getByLabel('Uživatelské jméno').fill('GATEWAY');
    const schemas = dialog.getByLabel('Proxy schémata Oracle');
    const readOnly = dialog.getByLabel('Pouze pro čtení');
    const auto = dialog.getByLabel('Autocommit', { exact: true });
    await expect(auto).toBeDisabled();
    await readOnly.uncheck();
    await expect(auto).toBeEnabled();
    await expect(auto).not.toBeChecked();
    await expect(dialog.locator('#transaction-help')).toContainText('ROLLBACK');
    await auto.check();
    await readOnly.check();
    await expect(auto).not.toBeChecked();
    await readOnly.uncheck();
    await expect(auto).toBeChecked();
    const save = dialog.getByRole('button', { name: 'Uložit uživatele' });
    await schemas.fill('HR\n SALES \n\n');
    await save.click();
    const rows = group.locator('.proxy-login');
    await expect(rows).toHaveText(['GATEWAY[HR]', 'GATEWAY[SALES]']);
    const edit = button(`Upravit ${name} · Gateway`);
    await edit.click();
    await expect(schemas).toHaveValue('HR\nSALES');
    await expect(auto).toBeChecked();
    await auto.uncheck();
    await page.setViewportSize({ width: 1024, height: 600 });
    await dialog.getByLabel('Uložit heslo', { exact: true }).check();
    await expect(dialog.locator('textarea')).toHaveCount(1);
    expect(
      await dialog.evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBe(0);
    await dialog.screenshot({ path: 'test-results/user-schemas.png' });
    await dialog.getByLabel('Uložit heslo', { exact: true }).uncheck();
    await schemas.fill('HR\nSALES\nHR');
    await save.click();
    await expect(dialog.getByRole('alert')).toContainText('již');
    await schemas.fill('SALES\nREPORTS');
    await save.click();
    await page.keyboard.press('Escape');
    await expect(schemas).toBeVisible();
    await save.click();
    await expect(page.locator('.action-dialog')).toContainText('HR');
    await page.locator('.action-dialog .primary').click();
    await expect(rows).toHaveText(['GATEWAY[REPORTS]', 'GATEWAY[SALES]']);
    await page.reload();
    await edit.click();
    await expect(schemas).toHaveValue('REPORTS\nSALES');
    await expect(auto).not.toBeChecked();
    await expect(readOnly).not.toBeChecked();
    const accounts = await (await page.request.get('/api/connections')).json();
    const family = accounts.filter((p) => p.databaseId === database.id);
    expect(family).toHaveLength(3);
    expect(family.every((p) => p.autoCommit === false)).toBe(true);
  } finally {
    await page.request.delete(`/api/databases/${database.id}`, { data: {} });
  }
});

test('user and proxy actions apply to the selected row', async ({ page }) => {
  const post = async (path, data) =>
    (await page.request.post('/api/' + path, { data })).json();
  const { database } = await post('databases', {
    name: 'Accounts ' + Date.now(),
    type: 'oracle',
    host: 'db.test',
    port: 1521,
    database: 'SERVICE',
  });
  try {
    const { profile: user } = await post(`databases/${database.id}/users`, {
      username: 'GATEWAY',
      password: 'test-password',
      savePassword: true,
    });
    const { profiles } = await post(`connections/${user.id}/proxies`, {
      schemas: ['HR', 'SALES'],
    });
    const [hr, sales] = profiles;
    const sessions = new Map();
    for (const profile of [user, hr, sales]) {
      await page.route(
        `**/api/connections/${profile.id}/connect`,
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
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const group = page.locator(`[data-database-id="${database.id}"]`);
    const action = (verb, account) =>
      group.getByRole('button', {
        name: `${verb} ${account.name}`,
        exact: true,
      });
    for (const account of [user, hr, sales]) {
      await expect(action('Připojit', account)).toBeEnabled();
      const label = account.proxySchema
        ? `GATEWAY[${account.proxySchema}]`
        : 'GATEWAY';
      const row = group.getByRole('button', {
        name: account.proxySchema ? label : 'GATEWAY Oracle · GATEWAY',
        exact: true,
      });
      await expect(row).toHaveText(label);
      await expect(row).toHaveAttribute('title', account.name);
      await action('Připojit', account).click();
      await expect(action('Odpojit', account)).toBeEnabled();
      await expect(page.locator('.worksheet-binding')).toContainText('Demo');
      expect(sessions.size).toBe([user, hr, sales].indexOf(account) + 1);
    }
    await group.screenshot({ path: 'test-results/account-actions.png' });
    await group
      .locator('.connection-select')
      .filter({ hasText: 'SALES' })
      .dblclick();
    for (const account of [user, hr]) {
      await action('Odpojit', account).click();
      await expect(action('Připojit', account)).toBeEnabled();
      const path = `/api/sessions/${sessions.get(account.id)}/objects`;
      await expect
        .poll(async () => (await page.request.get(path)).status())
        .toBe(410);
      await expect(action('Odpojit', sales)).toBeEnabled();
      await expect(page.locator('.worksheet-binding')).toContainText(
        'GATEWAY[SALES]',
      );
    }
    const dialog = page.getByRole('dialog');
    await action('Upravit', user).click();
    await expect(dialog.getByLabel('Uživatelské jméno')).toHaveValue('GATEWAY');
    await page.keyboard.press('Escape');
    await action('Upravit', sales).click();
    const schema = dialog.getByLabel('Cílové schéma');
    await expect(schema).toHaveValue('SALES');
    await schema.fill('HR');
    const save = dialog.getByRole('button', { name: 'Uložit schéma' });
    await save.click();
    await expect(dialog.getByRole('alert')).toContainText('již');
    await schema.fill('REPORTS');
    await save.click();
    await expect(group.locator('.connection-select').last()).toHaveText(
      'GATEWAY[REPORTS]',
    );
    await expect(group.locator('.live-dot')).toHaveCount(0);
    await expect(page.locator('.explorer-pane')).toBeVisible();
    await expect(page.locator('.run-button')).toBeDisabled();
    await page.reload();
    await expect(group.locator('.connection-select').last()).toHaveText(
      'GATEWAY[REPORTS]',
    );
  } finally {
    await page.request.delete(`/api/databases/${database.id}`, { data: {} });
  }
});

test('database toggle connects all users and proxies in place', async ({
  page,
}) => {
  const post = async (path, data) =>
    (await page.request.post('/api/' + path, { data })).json();
  const name = 'All ' + Date.now();
  const { database } = await post('databases', {
    name,
    type: 'oracle',
    host: 'db.test',
    database: 'SERVICE',
  });
  try {
    const users = `databases/${database.id}/users`;
    const { profile: user } = await post(users, { username: 'GATEWAY' });
    const { profiles: proxies } = await post(`connections/${user.id}/proxies`, {
      schemas: ['HR', 'SALES'],
    });
    const { profile: writer } = await post(users, {
      username: 'WRITER',
      readOnly: false,
      savePassword: true,
      password: 'stored',
    });
    const accounts = [user, ...proxies, writer];
    const calls = [];
    let rejectProxy = false;
    for (const profile of accounts) {
      await page.route(
        `**/api/connections/${profile.id}/connect`,
        async (route) => {
          calls.push([profile.id, route.request().postDataJSON()]);
          if (rejectProxy && profile.proxySchema === 'HR')
            return route.fulfill({
              status: 400,
              json: { error: 'No proxy access' },
            });
          const { sessionId } = await post(
            'connections/demo-sqlite/connect',
            {},
          );
          await route.fulfill({ json: { sessionId, profile } });
        },
      );
    }
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const group = page.locator(`[data-database-id="${database.id}"]`);
    const connect = group.getByRole('button', {
      name: `Připojit všechny uživatele a proxy k databázi ${name}`,
    });
    const disconnect = group.locator('.database-disconnect');
    const dialog = page.getByRole('dialog');
    await connect.click();
    await dialog.getByRole('button', { name: 'Zrušit' }).click();
    await expect(connect).toBeEnabled();
    expect(calls).toHaveLength(0);
    const connectAll = async () => {
      await connect.click();
      await dialog.getByLabel('Heslo', { exact: true }).fill('temporary');
      await dialog
        .getByRole('button', { name: 'Připojit', exact: true })
        .click();
      await expect(disconnect).toBeEnabled();
    };
    await group.locator('.database-group-toggle').click();
    await connectAll();
    expect(calls).toEqual([
      [user.id, { password: 'temporary', savePassword: false }],
      [proxies[0].id, { password: 'temporary' }],
      [proxies[1].id, { password: 'temporary' }],
      [writer.id, {}],
    ]);
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    await group.locator('.database-group-toggle').click();
    await expect(group.locator('.live-dot')).toHaveCount(4);
    await expectAlignedAccounts(group);
    await expect(page.locator('.toast-message')).toContainText('4 z 4');
    const shields = group.getByRole('img', { name: 'Pouze pro čtení' });
    await expect(shields).toHaveCount(3);
    await expect(
      group.locator('.proxy-connections .account-readonly'),
    ).toHaveCount(2);
    const rows = group.locator('.connection-item');
    const plain = rows.filter({ hasText: 'WRITER' });
    await expect(plain.locator('.account-readonly')).toHaveCount(0);
    for (const theme of ['dark', 'light']) {
      if (theme === 'light')
        await page.locator('.theme-picker select').selectOption('light');
      const color = await shields
        .first()
        .evaluate((el) => getComputedStyle(el).color);
      await expect(plain.locator('.connection-label')).not.toHaveCSS(
        'color',
        color,
      );
      const readOnly = group.locator('.connection-item:has(.account-readonly)');
      await expect(readOnly).toHaveCount(3);
      for (const row of await readOnly.all()) {
        await expect(row.locator('.connection-label')).toHaveCSS(
          'color',
          color,
        );
        const dot = await row.locator('.live-dot').boundingBox();
        const icon = await row.locator('.account-readonly').boundingBox();
        const toggle = await row.locator('.account-disconnect').boundingBox();
        expect(dot.x + dot.width).toBeLessThanOrEqual(icon.x);
        expect(icon.x + icon.width).toBeLessThanOrEqual(toggle.x);
      }
      await group.screenshot({
        path: 'test-results/readonly-' + theme + '.png',
      });
    }
    await disconnect.click();
    await expect(connect).toBeEnabled();
    await expect(group.locator('.live-dot')).toHaveCount(0);
    await expect(
      group.locator('.account-readonly ~ .account-connect'),
    ).toHaveCount(3);
    rejectProxy = true;
    await connectAll();
    await expect(group.locator('.live-dot')).toHaveCount(3);
    await expect(page.locator('.toast-message')).toContainText(
      'No proxy access',
    );
    await expect(group.locator('.account-connect')).toHaveCount(1);
    await expect(group.locator('.account-connect')).toHaveAttribute(
      'aria-label',
      'Připojit ' + proxies[0].name,
    );
    await group.screenshot({ path: 'test-results/connect-accounts.png' });
    rejectProxy = false;
    await group.locator('.account-connect').click();
    await dialog.getByLabel('Heslo', { exact: true }).fill('temporary');
    await dialog.getByRole('button', { name: 'Připojit', exact: true }).click();
    await expect(group.locator('.live-dot')).toHaveCount(4);
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    await disconnect.click();
    await expect(group.locator('.live-dot')).toHaveCount(0);
    await expect(page.locator('.worksheet-disconnect')).toBeEnabled();
  } finally {
    await page.request.delete(`/api/databases/${database.id}`, { data: {} });
  }
});

test('database edits preserve sessions and protect active targets', async ({
  page,
}) => {
  test.setTimeout(60000);
  const profiles = await (await page.request.get('/api/connections')).json();
  const demo = profiles.find((item) => item.id === 'demo-sqlite');
  const response = await page.request.post('/api/databases', {
    data: {
      name: `Shared ${Date.now()}`,
      type: 'sqlite',
      filename: demo.filename,
    },
  });
  const { database } = await response.json();
  try {
    for (const name of ['First', 'Second'])
      await page.request.post(`/api/databases/${database.id}/users`, {
        data: { name },
      });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const group = page.locator(`[data-database-id="${database.id}"]`);
    const disconnect = group.locator('.database-disconnect');
    const connect = group.locator('.database-connect');
    await expect(connect).toBeEnabled();
    const connectBoth = async () => {
      for (const name of ['First', 'Second']) {
        await group
          .locator('.connection-select')
          .filter({ hasText: name })
          .dblclick();
        await expect(page.locator('.worksheet-binding')).toContainText(name);
      }
      await expect(group.locator('.connection-select .live-dot')).toHaveCount(
        2,
      );
    };
    await connect.click();
    await expect(group.locator('.connection-select .live-dot')).toHaveCount(2);
    await expect(disconnect).toBeEnabled();
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    await disconnect.click();
    await expect(group.locator('.connection-select .live-dot')).toHaveCount(0);
    await expect(page.locator('.worksheet-disconnect')).toBeEnabled();
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    await connectBoth();
    const remove = group.locator('.database-group-heading .danger-hover');
    await remove.click();
    await expect(page.locator('.global-error')).toContainText('odpojte');
    await expect(page.locator('.action-dialog')).toHaveCount(0);
    const url = '/api/databases/' + database.id;
    const deleted = await page.request.delete(url, { data: {} });
    expect(deleted.status()).toBe(409);
    const changed = await page.request.put(url, {
      data: { ...database, filename: 'blocked.db' },
    });
    expect(changed.status()).toBe(409);
    await group.locator('.database-group-heading').screenshot({
      path: 'test-results/database-actions.png',
    });
    await group
      .getByRole('button', {
        name: `Upravit databázi ${database.name}`,
        exact: true,
      })
      .click();
    const dialog = page.getByRole('dialog');
    const path = dialog.getByLabel('Cesta k souboru na serveru');
    await expect(path).toBeDisabled();
    await expect(dialog.locator('.modal-delete')).toBeDisabled();
    await expect(dialog.locator('.database-engine select')).toBeDisabled();
    await expect(dialog.locator('.connection-section')).toHaveCount(2);
    await dialog
      .getByLabel('Kategorie databáze')
      .selectOption({ label: 'DEV' });
    await dialog.getByLabel('Lokace databáze').selectOption({ label: 'LOCAL' });
    await dialog
      .getByLabel('Název databáze', { exact: true })
      .fill(database.name + ' renamed');
    await dialog.getByRole('button', { name: 'Uložit databázi' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('.explorer-pane')).toBeVisible();
    await expect(group.locator('.connection-select .live-dot')).toHaveCount(2);
    await expect(page.locator('.connection-select .live-dot')).toHaveCount(3);
    await expect(page.locator('.worksheet-binding')).toContainText(
      'renamed · Second',
    );
    await expect(page.locator('.worksheet-disconnect')).toBeEnabled();
    const other = await page.context().newPage();
    try {
      await other.goto('/');
      const otherGroup = other.locator(`[data-database-id="${database.id}"]`);
      await otherGroup
        .getByRole('button', { name: /Upravit databázi/ })
        .click();
      const settings = other.getByRole('dialog');
      await expect(settings.getByRole('status')).toContainText('odpojte');
      await expect(settings.locator('.modal-delete')).toBeDisabled();
      await expect(
        settings.getByLabel('Cesta k souboru na serveru'),
      ).toBeDisabled();
      await settings
        .getByLabel('Název databáze', { exact: true })
        .fill(database.name + ' updated');
      await settings.getByRole('button', { name: 'Uložit databázi' }).click();
      await expect(page.locator('.worksheet-binding')).toContainText(
        'updated · Second',
      );
      await expect(group.locator('.live-dot')).toHaveCount(2);
    } finally {
      await other.close();
    }
    await page.locator('.code-input').fill('SELECT 12345');
    await page.locator('.code-input').press('F8');
    await expect(page.getByRole('cell', { name: '12345' })).toBeVisible();
    await disconnect.click();
    await expect(connect).toBeEnabled();
    await group.getByRole('button', { name: /Upravit databázi/ }).click();
    await expect(path).toBeEnabled();
    await dialog.locator('.modal-delete').click();
    const confirmation = page.locator('.action-dialog');
    await confirmation.getByText('Zrušit').click();
    await expect(confirmation).toHaveCount(0);
    await expect(dialog.locator('.modal-delete')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await remove.click();
    await confirmation.getByText('Zrušit').click();
    await expect(confirmation).toHaveCount(0);
    await expect(group.locator('.connection-select')).toHaveCount(2);
    await remove.click();
    await confirmation.getByRole('button', { name: 'Smazat' }).click();
    await expect(group).toHaveCount(0);
    const remaining = await (await page.request.get('/api/connections')).json();
    expect(remaining.some((p) => p.databaseId === database.id)).toBe(false);
  } finally {
    await page.request.delete(`/api/databases/${database.id}`, { data: {} });
  }
});
