import { test, expect } from './fixtures';

test(
  'saved passwords can be kept, replaced and ' +
    'removed without being returned to the ' +
    'browser',
  async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const name = 'Password settings test';
    let profile;
    const readProfile = async () => {
      const profiles = await (
        await page.request.get('/api/connections')
      ).json();
      return profiles.find((p) => p.name === name);
    };
    const edit = async () => {
      await page
        .getByRole('button', { name: 'Správa připojení', exact: true })
        .click();
      await page
        .getByRole('button', { name: `Upravit ${name}`, exact: true })
        .click();
    };
    try {
      await page
        .getByRole('button', { name: 'Rychlé připojení', exact: true })
        .click();
      await page
        .getByRole('textbox', { name: 'Název připojení', exact: true })
        .fill(name);
      await page
        .getByRole('textbox', { name: 'Databáze', exact: true })
        .fill('test');
      await page
        .getByRole('textbox', { name: 'Uživatelské jméno', exact: true })
        .fill('reader');
      await page
        .getByRole('checkbox', { name: 'Uložit heslo', exact: true })
        .check();
      await page
        .getByRole('dialog')
        .getByLabel('Heslo', { exact: true })
        .fill('saved-password-canary');
      await page
        .getByRole('button', { name: /^Uložit (připojení|uživatele)$/ })
        .click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      profile = await readProfile();
      expect(profile.hasSavedPassword).toBe(true);
      expect(JSON.stringify(profile)).not.toContain('saved-password-canary');
      await edit();
      await expect(
        page.getByRole('dialog').getByLabel('Heslo', { exact: true }),
      ).toHaveValue('');
      await expect(
        page.getByRole('dialog').getByLabel('Heslo', { exact: true }),
      ).toHaveAttribute('placeholder', 'Ponechat uložené heslo');
      await page
        .getByRole('button', { name: /^Uložit (připojení|uživatele)$/ })
        .click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      expect((await readProfile()).hasSavedPassword).toBe(true);
      await edit();
      await page
        .getByRole('dialog')
        .getByLabel('Heslo', { exact: true })
        .fill('replacement-password-canary');
      await page
        .getByRole('button', { name: /^Uložit (připojení|uživatele)$/ })
        .click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      expect((await readProfile()).hasSavedPassword).toBe(true);
      await edit();
      await page
        .getByRole('checkbox', { name: 'Uložit heslo', exact: true })
        .uncheck();
      await expect(
        page.getByText('Uložením připojení se uložené heslo odstraní.'),
      ).toBeVisible();
      await page
        .getByRole('button', { name: /^Uložit (připojení|uživatele)$/ })
        .click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      expect((await readProfile()).hasSavedPassword).toBe(false);
      expect(
        await page.evaluate(() => JSON.stringify(localStorage)),
      ).not.toContain('password-canary');
    } finally {
      if (profile)
        await page.request.delete(`/api/connections/${profile.id}`, {
          data: {},
        });
    }
  },
);

test(
  'login can remember a password and subsequent ' +
    'connections skip the password ' +
    'dialog',
  async ({ page }) => {
    page.setDefaultTimeout(5000);
    const name = `Remember login ${Date.now()}`;
    const created = await page.request.post('/api/connections', {
        data: {
          name,
          type: 'oracle',
          host: 'localhost',
          port: 1521,
          database: 'service',
          username: 'reader',
        },
      }),
      profile = await created.json(),
      requests = [];
    let savedProfile = profile,
      rejectStored = false;
    // Use a real SQLite session for navigation without an Oracle server.
    await page.route(
      `**/api/connections/${profile.id}/connect`,
      async (route) => {
        const body = route.request().postDataJSON();
        requests.push(body);
        if (rejectStored && body.password === undefined) {
          await route.fulfill({
            status: 400,
            json: { error: 'Saved password expired' },
          });
          return;
        }
        if (body.savePassword !== undefined) {
          const response = await page.request.put(
            `/api/connections/${profile.id}`,
            { data: { ...savedProfile, ...body } },
          );
          savedProfile = await response.json();
        }
        const connection = await page.request.post(
          '/api/connections/demo-sqlite/connect',
          { data: {} },
        );
        expect(connection.ok()).toBe(true);
        const connected = await connection.json();
        expect(connected.sessionId).toBeTruthy();
        await route.fulfill({
          json: { sessionId: connected.sessionId, profile: savedProfile },
        });
      },
    );
    try {
      await page.goto('/');
      await expect(page.getByText('Dotaz dokončen')).toBeVisible();
      await page
        .locator('.connection-select')
        .filter({ hasText: name })
        .click();
      await expect(
        page.getByRole('heading', { name: 'Připojit k databázi', exact: true }),
      ).toBeVisible();
      await page
        .getByRole('dialog')
        .getByLabel('Heslo', { exact: true })
        .fill('login-password-canary');
      await page
        .getByRole('checkbox', { name: 'Uložit heslo', exact: true })
        .check();
      await page.getByRole('button', { name: 'Připojit', exact: true }).click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      expect(requests[0]).toEqual({
        password: 'login-password-canary',
        savePassword: true,
      });
      await page
        .getByRole('button', { name: 'Odpojit databázi', exact: true })
        .click();
      await expect(page.locator('.worksheet-binding')).toContainText(
        'Odpojeno',
      );
      await page
        .locator('.connection-select')
        .filter({ hasText: name })
        .click();
      await expect.poll(() => requests.length).toBe(2);
      expect(requests[1]).toEqual({});
      await expect(page.getByRole('dialog')).not.toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Odpojit databázi', exact: true }),
      ).toBeVisible();
      await page
        .getByRole('button', { name: 'Odpojit databázi', exact: true })
        .click();
      await expect(page.locator('.worksheet-binding')).toContainText(
        'Odpojeno',
      );
      rejectStored = true;
      const editor = page.locator('.code-input');
      await editor.fill('SELECT 831;');
      await editor.press('Control+Enter');
      await page.getByRole('button', { name: 'Ano', exact: true }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(
        'Saved password expired',
      );
      await expect(
        page.getByRole('checkbox', { name: 'Uložit heslo', exact: true }),
      ).toBeChecked();
      await page
        .getByRole('dialog')
        .getByLabel('Heslo', { exact: true })
        .fill('temporary-password');
      await page
        .getByRole('checkbox', { name: 'Uložit heslo', exact: true })
        .uncheck();
      await page.getByRole('button', { name: 'Připojit', exact: true }).click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      await expect(page.getByRole('cell', { name: '831' })).toBeVisible();
      expect(requests[3]).toEqual({
        password: 'temporary-password',
        savePassword: false,
      });
      const profiles = await (
        await page.request.get('/api/connections')
      ).json();
      expect(
        profiles.find((item) => item.id === profile.id).hasSavedPassword,
      ).toBe(false);
      expect(
        await page.evaluate(() => JSON.stringify(localStorage)),
      ).not.toContain('login-password-canary');
      await page.locator('.worksheet-disconnect').click();
      await editor.fill('SELECT 832;');
      await editor.press('F8');
      await page.getByRole('button', { name: 'Ano', exact: true }).click();
      await page
        .getByRole('dialog')
        .getByLabel('Heslo', { exact: true })
        .press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.locator('.worksheet-binding')).toContainText(
        'Odpojeno',
      );
      expect(requests).toHaveLength(4);
    } finally {
      await page.request
        .delete(`/api/connections/${profile.id}`, { data: {}, timeout: 3000 })
        .catch(() => {});
    }
  },
);
