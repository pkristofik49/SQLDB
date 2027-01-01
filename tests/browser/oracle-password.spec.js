import { test, expect } from './fixtures';

test('Oracle expiry choices, reminders and manual password change', async ({
  page,
}) => {
  async function post(path, data) {
    const result = await page.request.post('/api/' + path, { data });
    expect(result.ok()).toBe(true);
    return result.json();
  }
  const { database } = await post('databases', {
    name: 'Expiry ' + Date.now(),
    type: 'oracle',
    host: 'db.test',
    database: 'TEST',
  });
  try {
    const { profile } = await post('databases/' + database.id + '/users', {
      username: 'TESTER',
      savePassword: true,
      password: 'before',
    });
    const base = '**/connections/' + profile.id;
    await page.route(base + '/connect', async (route) => {
      const { sessionId } = await post('connections/demo-sqlite/connect', {});
      await route.fulfill({
        json: {
          profile,
          sessionId,
          passwordWarning: 'ORA-28002: 3 days',
        },
      });
    });
    const changes = [];
    await page.route(base + '/change-password', (route) => {
      changes.push(route.request().postDataJSON());
      return route.fulfill({ json: { changed: true } });
    });
    const group = page.locator('[data-database-id="' + database.id + '"]');
    const login = async () => {
      await page.goto('/');
      await expect(page.getByText('Dotaz dokončen')).toBeVisible();
      await group.locator('.database-connect').click();
    };
    const warning = page.getByRole('dialog', { name: 'Platnost hesla Oracle' });
    const form = page.getByRole('dialog', { name: 'Změnit heslo' });
    const button = (name) => page.getByRole('button', { name, exact: true });
    await login();
    await expect(warning).toContainText('ORA-28002');
    await button('Pokračovat bez změny').click();
    await expect(group.locator('.live-dot')).toHaveCount(1);
    await login();
    await button('Dnes už neupozorňovat').click();
    await expect(group.locator('.live-dot')).toHaveCount(1);
    await login();
    await expect(group.locator('.live-dot')).toHaveCount(1);
    await expect(warning).not.toBeVisible();
    await page.clock.setFixedTime(new Date(Date.now() + 86400000));
    await login();
    await warning.getByRole('button', { name: 'Změnit heslo' }).click();
    const current = form.getByLabel('Současné heslo');
    await expect(current).toHaveAttribute('placeholder', '••••••••');
    await form.getByLabel('Nové heslo', { exact: true }).fill('after');
    await form.getByLabel('Potvrzení nového hesla').fill('wrong');
    await button('Změnit heslo').click();
    await expect(form.getByRole('alert')).toBeVisible();
    expect(changes).toHaveLength(0);
    await form.getByLabel('Potvrzení nového hesla').fill('after');
    await button('Změnit heslo').click();
    await expect(form.getByRole('status')).toHaveText('Heslo bylo změněno.');
    await form.getByRole('button', { name: 'Zavřít' }).click();
    expect(changes[0]).not.toHaveProperty('password');
    expect(changes[0]).toMatchObject({
      useSavedPassword: true,
      newPassword: 'after',
    });
    await expect(group.locator('.live-dot')).toHaveCount(1);
    await button('Upravit ' + profile.name).click();
    const footer = page.locator('.connection-settings .modal-footer');
    const test = await footer.locator('.test-connection').boundingBox();
    const change = await footer.locator('.change-password').boundingBox();
    const save = await footer.locator('[type="submit"]').boundingBox();
    expect(save.y).toBeCloseTo(test.y, 0);
    expect(change.y).toBeCloseTo(test.y, 0);
    expect(change.x).toBeGreaterThanOrEqual(test.x + test.width);
    await button('Změnit heslo').click();
    await expect(current).toHaveAttribute('placeholder', '••••••••');
    await current.fill('override');
    await form.getByLabel('Nové heslo', { exact: true }).fill('next');
    await form.getByLabel('Potvrzení nového hesla').fill('next');
    await form.getByRole('button', { name: 'Změnit heslo' }).click();
    await expect(form.getByRole('status')).toHaveText('Heslo bylo změněno.');
    expect(changes[1]).toMatchObject({
      password: 'override',
      newPassword: 'next',
    });
    expect(changes[1]).not.toHaveProperty('useSavedPassword');
    await form.getByRole('button', { name: 'Zavřít' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
    await button('Edit ' + profile.name).click();
    const buttons = footer.getByRole('button');
    await expect(buttons).toHaveCount(5);
    const first = await buttons.first().boundingBox();
    for (const action of await buttons.all()) {
      expect((await action.boundingBox()).y).toBeCloseTo(first.y, 0);
    }
  } finally {
    await page.request.delete('/api/databases/' + database.id, { data: {} });
  }
});
