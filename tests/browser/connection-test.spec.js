import { test, expect, openPostgresUser } from './fixtures';

test('database defaults prefill only new users', async ({ page }) => {
  const name = 'Defaults ' + Date.now();
  let id;
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page.getByRole('button', { name: 'Nová databáze' }).click();
    const form = page.locator('.connection-settings[data-mode]');
    await form.getByLabel('Název databáze', { exact: true }).fill(name);
    await form.getByLabel('Databáze', { exact: true }).fill('testdb');
    const enable = form.locator('.defaults input').first();
    const read = form.locator('.defaults input').nth(1);
    const auto = form.locator('.defaults input').last();
    await expect(read).toBeDisabled();
    await expect(auto).toBeDisabled();
    await enable.check();
    await read.uncheck();
    await auto.check();
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/databases') && r.status() === 201,
    );
    await form.getByText('Uložit databázi').click();
    id = (await (await saved).json()).database.id;
    const group = page.locator('[data-database-id="' + id + '"]');
    const add = group.getByRole('button', {
      name: 'Přidat uživatele do ' + name,
    });
    await add.click();
    await expect(form.getByLabel('Pouze pro čtení')).not.toBeChecked();
    const commit = form.getByLabel('Autocommit', { exact: true });
    await expect(commit).toBeChecked();
    await commit.uncheck();
    await form.getByLabel('Uživatelské jméno').fill('reader');
    await form.getByLabel('Název uživatele / přístupu').fill('Reader');
    await form.getByText('Uložit uživatele').click();
    await expect(form).toHaveCount(0);
    await group
      .getByRole('button', { name: 'Upravit databázi ' + name })
      .click();
    await expect(auto).toBeChecked();
    await enable.uncheck();
    await form.getByText('Uložit databázi').click();
    await expect(form).toHaveCount(0);
    await add.click();
    await expect(form.getByLabel('Pouze pro čtení')).toBeChecked();
    const accounts = await (await page.request.get('/api/connections')).json();
    expect(accounts.find((a) => a.databaseId === id)).toMatchObject({
      readOnly: false,
      autoCommit: false,
    });
  } finally {
    if (id) await page.request.delete('/api/databases/' + id, { data: {} });
  }
});

test('test an unsaved database without changing the open editor', async ({
  page,
}) => {
  const profiles = await (await page.request.get('/api/connections')).json();
  const demo = profiles.find((row) => row.id === 'demo-sqlite');
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const binding = page.locator('.worksheet-binding');
  const original = await binding.innerText();
  await page.getByRole('button', { name: 'Nová databáze' }).click();
  const form = page.locator('.connection-settings[data-mode]');
  const check = form.getByRole('button', { name: 'Test připojení' });
  await form.locator('.database-engine select').selectOption('sqlite');
  await expect(check).toBeDisabled();
  await form.getByLabel('Název databáze', { exact: true }).fill('Test SQLite');
  await expect(check).toBeDisabled();
  await form.getByLabel('Cesta k souboru na serveru').fill(demo.filename);
  await check.click();
  await expect(form.locator('.probe-feedback')).toHaveText(
    'Připojení bylo úspěšné.',
  );
  await expect(check).toHaveClass(/passed/);
  await form.screenshot({ path: 'test-results/connection-test-ok.png' });
  await expect(form).toBeVisible();
  await form
    .getByLabel('Cesta k souboru na serveru')
    .fill(demo.filename + '.missing');
  await expect(check).not.toHaveClass(/passed/);
  await check.click();
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(check).toHaveClass(/failed/);
  await expect(form).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(binding).toHaveText(original, { useInnerText: true });
});

test('temporary database and user logins leave drafts unchanged', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const form = page.locator('.connection-settings[data-mode]');
  const check = form.getByRole('button', { name: 'Test připojení' });
  const result = page.getByRole('dialog', { name: 'Test připojení' });
  const requests = [];
  await page.route('**/api/connections/test', async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  const submit = async () => {
    await result.getByLabel('Heslo', { exact: true }).fill('once');
    await result.getByRole('button', { name: 'Test připojení' }).click();
    await expect(result.getByRole('status')).toHaveText(
      'Připojení bylo úspěšné.',
    );
    await page.keyboard.press('Escape');
  };
  await page.getByRole('button', { name: 'Nová databáze' }).click();
  await form.getByLabel('Název databáze', { exact: true }).fill('TEST');
  await expect(check).toBeDisabled();
  await form.getByLabel('Databáze', { exact: true }).fill('draft');
  await page.route('**/api/databases/test', async (route) => {
    const body = route.request().postDataJSON();
    expect(body.database).toBe('draft');
    expect(body.username).toBeUndefined();
    expect(body.password).toBeUndefined();
    await route.fulfill({ json: { method: 'tcp' } });
  });
  await check.click();
  await expect(check).toHaveClass(/passed/);
  await expect(result).toHaveCount(0);
  expect(requests).toHaveLength(0);
  await expect(form.getByLabel('Databáze', { exact: true })).toHaveValue(
    'draft',
  );
  await page.keyboard.press('Escape');
  const name = 'Test connection ' + Date.now();
  try {
    await openPostgresUser(page, name);
    await check.click();
    await submit();
    expect(requests[0]).toMatchObject({
      database: 'example',
      username: 'reader',
      password: 'once',
    });
    await form.getByLabel('Uložit heslo', { exact: true }).check();
    await form.getByLabel('Heslo', { exact: true }).fill('draft-password');
    await check.click();
    await expect(result.getByRole('status')).toHaveText(
      'Připojení bylo úspěšné.',
    );
    expect(requests[1].password).toBe('draft-password');
    await page.keyboard.press('Escape');
    await expect(form.getByLabel('Heslo', { exact: true })).toHaveValue(
      'draft-password',
    );
  } finally {
    const all = await (await page.request.get('/api/databases')).json();
    const db = all.find((item) => item.name === name);
    if (db) await page.request.delete('/api/databases/' + db.id, { data: {} });
  }
});
