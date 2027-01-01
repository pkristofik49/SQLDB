import { test, expect } from './fixtures';

test('S004 clones database settings into a new editable definition', async ({
  page,
}) => {
  const url = '/api/databases';
  const setting = 'clonePasswordsOnTargetChange';
  const initial = await (await page.request.get('/api/settings')).json();
  const name = 'Clone ' + Date.now();
  const data = {
    name,
    type: 'postgres',
    host: 'db.test',
    port: 5488,
    database: 'example',
    color: 'blue',
    categoryId: '1',
    locationId: '1',
    userDefaults: { readOnly: false, autoCommit: true },
  };
  const list = async () => (await page.request.get(url)).json();
  const button = (name) => page.getByRole('button', { name, exact: true });
  const dialog = page.locator('.connection-settings[open]');
  const field = (name) => dialog.getByLabel(name, { exact: true });
  const title = field('Název databáze');
  const type = dialog.locator('.database-engine select');
  try {
    const created = await page.request.post(url, { data });
    expect(created.status()).toBe(201);
    const { database } = await created.json();
    await page.request.post(url + '/' + database.id + '/users', {
      data: {
        name: 'Reader',
        username: 'reader',
        savePassword: true,
        password: 'test-clone-secret',
      },
    });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const panes = page.locator('.sidebar-panes > section');
    const layout = await panes.evaluateAll((els) =>
      els.map((el) => el.className),
    );
    expect(layout.length).toBeGreaterThan(1);
    const edit = button('Upravit databázi ' + name);
    await edit.click();
    await expect(type).toBeDisabled();
    await button('Klonovat').click();
    await expect(title).toHaveValue(name + ' (1)');
    await expect(type).toBeEnabled();
    await expect(field('Port')).toHaveValue('5488');
    await expect(dialog.getByText(/včetně uložených hesel/)).toBeVisible();
    await field('Server').fill('other.test');
    await expect(dialog.getByText(/bez hesel/)).toBeVisible();
    await field('Server').fill(data.host);
    await expect(dialog.locator('.defaults input').last()).toBeChecked();
    await expect(dialog.locator('.modal-delete')).toHaveCount(0);
    await title.fill(' ' + name.toUpperCase() + ' ');
    await expect(button('Uložit databázi')).toBeDisabled();
    await expect(dialog.getByRole('alert')).toContainText('již existuje');
    await title.fill(name + ' (1)');
    await button('Uložit databázi').click();
    await expect(dialog).not.toBeVisible();
    expect(
      await panes.evaluateAll((els) => els.map((el) => el.className)),
    ).toEqual(layout);
    const items = await list();
    const copy = items.find((item) => item.name === name + ' (1)');
    expect(copy).toMatchObject({
      ...data,
      name: name + ' (1)',
      users: [{ username: 'reader', hasSavedPassword: true }],
    });
    expect(JSON.stringify(items)).not.toContain('test-clone-secret');
    expect(copy.id).not.toBe(database.id);
    expect(items.find((d) => d.id === database.id).users).toHaveLength(1);
    await edit.click();
    await button('Klonovat').click();
    await expect(title).toHaveValue(name + ' (2)');
    await type.selectOption('oracle');
    await expect(dialog.getByText(/bez účtů a hesel/)).toBeVisible();
    await expect(field('Port')).toHaveValue('1521');
    await button('Zrušit').click();
    await expect(dialog).not.toBeVisible();
    expect(await list()).toEqual(items);
    await page
      .locator('.activity-bottom')
      .getByRole('button', { name: 'Nastavení', exact: true })
      .click();
    const settings = page.getByRole('dialog');
    await settings
      .getByRole('button', { name: 'Připojení', exact: true })
      .click();
    const toggle = settings.getByRole('switch', { name: /kopírovat hesla/ });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await button('Uložit změny').click();
    await expect(settings).not.toBeVisible();
    await edit.click();
    await button('Klonovat').click();
    await field('Server').fill('other.test');
    await expect(dialog.getByText(/novému cíli důvěřujete/)).toBeVisible();
    await button('Uložit databázi').click();
    await expect(dialog).not.toBeVisible();
    const remote = (await list()).find((d) => d.name === name + ' (2)');
    expect(remote.users[0].hasSavedPassword).toBe(true);
    await edit.click();
    await button('Klonovat').click();
    await type.selectOption('oracle');
    await button('Uložit databázi').click();
    await expect(dialog).not.toBeVisible();
    const oracle = (await list()).find((d) => d.name === name + ' (3)');
    expect(oracle).toMatchObject({
      type: 'oracle',
      port: 1521,
      database: data.database,
      users: [],
    });
  } finally {
    await page.request.put('/api/settings/' + setting, {
      data: { value: initial[setting] },
    });
    for (const item of await list())
      if (item.name.startsWith(name))
        await page.request.delete(url + '/' + item.id, { data: {} });
  }
});
