import { test, expect, openPostgresUser } from './fixtures';

test(
  'the user editor only reveals passwords on request ' +
    'and never resubmits an unchanged preview',
  async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const name = `Password settings test ${Date.now()}`;
    const dialog = page.getByRole('dialog');
    const input = dialog.getByLabel('Heslo', { exact: true });
    const show = dialog.getByRole('button', { name: 'Zobrazit heslo' });
    const hide = dialog.getByRole('button', { name: 'Skrýt heslo' });
    let reveals = 0;
    page.on('request', (request) => {
      if (request.url().endsWith('/reveal-password')) reveals++;
    });
    let profile;
    const readProfile = async () => {
      const profiles = await (
        await page.request.get('/api/connections')
      ).json();
      return profiles.find((p) => p.databaseName === name);
    };
    const edit = async () => {
      await page
        .getByRole('button', { name: 'Správa připojení', exact: true })
        .click();
      await page
        .getByRole('button', { name: `Upravit ${profile.name}`, exact: true })
        .click();
    };
    try {
      await openPostgresUser(page, name);
      await page
        .getByRole('checkbox', { name: 'Uložit heslo', exact: true })
        .check();
      await input.fill('saved-password-canary');
      await expect(input).toHaveAttribute('type', 'password');
      await expect(input).toHaveCSS('padding-right', '36px');
      await expect(show.locator('svg')).toBeVisible();
      await show.click();
      await expect(input).toHaveAttribute('type', 'text');
      await expect(input).toHaveValue('saved-password-canary');
      await hide.click();
      await expect(input).toHaveAttribute('type', 'password');
      await expect(input).toHaveValue('saved-password-canary');
      await page
        .getByRole('button', { name: 'Uložit uživatele', exact: true })
        .click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      profile = await readProfile();
      expect(profile.hasSavedPassword).toBe(true);
      expect(JSON.stringify(profile)).not.toContain('saved-password-canary');
      await edit();
      await expect(input).toHaveValue('');
      await expect(input).toHaveAttribute('placeholder', '••••••••');
      expect(reveals).toBe(0);
      const response = page.waitForResponse((res) =>
        res.url().endsWith('/reveal-password'),
      );
      await show.click();
      const reveal = await response;
      expect(reveal.ok()).toBe(true);
      expect(reveal.headers()['cache-control']).toBe('no-store');
      expect(reveal.headers().etag).toBeUndefined();
      await expect(input).toHaveValue('saved-password-canary');
      await expect(input).toHaveAttribute('type', 'text');
      await hide.click();
      await expect(input).toHaveAttribute('type', 'password');
      await expect(input).toHaveValue('');
      await show.click();
      await expect(input).toHaveValue('saved-password-canary');
      const save = page.waitForRequest(
        (req) =>
          req.method() === 'PUT' && req.url().endsWith('/users/' + profile.id),
      );
      await page
        .getByRole('button', { name: 'Uložit uživatele', exact: true })
        .click();
      expect((await save).postDataJSON().password).toBeUndefined();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      expect((await readProfile()).hasSavedPassword).toBe(true);
      await edit();
      await expect(input).toHaveAttribute('type', 'password');
      await expect(input).toHaveValue('');
      await input.fill('replacement-password-canary');
      await show.click();
      await expect(input).toHaveValue('replacement-password-canary');
      expect(reveals).toBe(2);
      await page
        .getByRole('button', { name: 'Uložit uživatele', exact: true })
        .click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      expect((await readProfile()).hasSavedPassword).toBe(true);
      await edit();
      await show.click();
      await expect(input).toHaveValue('replacement-password-canary');
      await page
        .getByRole('checkbox', { name: 'Uložit heslo', exact: true })
        .uncheck();
      await expect(
        page.getByText('Uložením připojení se uložené heslo odstraní.'),
      ).toBeVisible();
      await page
        .getByRole('button', { name: 'Uložit uživatele', exact: true })
        .click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
      expect((await readProfile()).hasSavedPassword).toBe(false);
      expect(
        await page.evaluate(() => JSON.stringify(localStorage)),
      ).not.toContain('password-canary');
    } finally {
      if (profile)
        await page.request.delete(`/api/databases/${profile.databaseId}`, {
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
        .dblclick();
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
        .dblclick();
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
