import { test, expect } from './fixtures';

test('settings use two panes and only affect the example', async ({ page }) => {
  await page.goto('/');
  const button = page.locator('.activity-bottom').getByRole('button', {
    name: 'Nastavení',
    exact: true,
  });
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Nastavení' });
  const control = dialog.getByRole('switch', { name: 'Ukázkové nastavení' });
  await dialog.getByRole('button', { name: 'Obecné' }).click();
  await expect(control).toBeFocused();
  await control.check({ force: true });
  await expect(control).toBeChecked();
  await dialog.screenshot({ path: 'test-results/settings-example.png' });
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await button.click();
  await expect(control).not.toBeChecked();
  await dialog.locator('footer button').click();
  await expect(dialog).not.toBeVisible();
});

test('edit locks the engine and confirms both deletions', async ({ page }) => {
  const name = 'Test ' + Date.now();
  const response = await page.request.post('/api/databases', {
    data: { name, type: 'oracle', host: 'db.test', database: 'SERVICE' },
  });
  const { database } = await response.json();
  const path = '/api/databases/' + database.id;
  try {
    await page.request.post(path + '/users', {
      data: { name: 'Gateway', username: 'SALES' },
    });
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const modal = page.locator('.connection-settings[open]');
    const remove = modal.getByRole('button', { name: 'Smazat', exact: true });
    const button = (name) => page.getByRole('button', { name, exact: true });
    await button('Nová databáze').click();
    await expect(modal.locator('.database-option:enabled')).toHaveCount(3);
    await expect(remove).toHaveCount(0);
    await page.keyboard.press('Escape');
    const edit = button('Upravit ' + name + ' · Gateway');
    const check = async (label) => {
      for (const accept of [false, true]) {
        let prompt;
        page.once('dialog', async (d) => {
          prompt = d.message();
          if (accept) await d.accept();
          else await d.dismiss();
        });
        await remove.click();
        expect(prompt).toContain(label);
        await expect(modal).toBeVisible({ visible: !accept });
      }
    };
    await edit.click();
    await check('Gateway');
    await expect(edit).toHaveCount(0);
    const editDb = button('Upravit databázi ' + name);
    await editDb.click();
    await expect(modal.locator('.database-option.oracle')).toBeEnabled();
    await expect(modal.locator('.database-option:disabled')).toHaveCount(2);
    await modal.screenshot({ path: 'test-results/locked-engine.png' });
    await check(name);
    await expect(editDb).toHaveCount(0);
  } finally {
    await page.request.delete(path, { data: {} });
  }
});

test('drag all three tab levels and restore order and SQL', async ({
  page,
}) => {
  const name = 'Second ' + Date.now();
  const response = await page.request.post('/api/connections', {
    data: {
      name,
      type: 'postgres',
      host: 'db.test',
      database: 'test',
      username: 'test',
    },
  });
  const profile = await response.json();
  try {
    const connectionIds = ['demo-sqlite', profile.id];
    await page.route('**/api/projects', (route) =>
      route.fulfill({
        json: [
          { id: 'one', name: 'One', connectionIds },
          { id: 'two', name: 'Two', connectionIds },
        ],
      }),
    );
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const projects = page.locator('.project-tabs [role=tab]');
    const connections = page.locator('.connection-tab');
    const docs = page.locator('.query-tab [role=tab]');
    const editor = page.locator('.code-input');
    await projects.last().dragTo(projects.first());
    await expect(projects).toHaveText(['Two', 'Bez projektu', 'One']);
    await projects.first().click();
    await expect(connections).toHaveCount(2);
    const original = await connections.allTextContents();
    await connections.first().dragTo(connections.last());
    const reversed = [...original].reverse();
    await expect(connections).toHaveText(reversed);
    const order = await page.evaluate(() =>
      localStorage.getItem('sqldb-tab-order'),
    );
    expect(order).not.toContain('db.test');
    expect(order).not.toContain('demo.sqlite');
    await expect(page.locator('.worksheet-binding')).toContainText('Demo');
    await editor.fill('SELECT 2');
    await page.locator('.new-tab-button').click();
    await editor.fill('SELECT 3');
    await docs.last().dragTo(docs.first());
    await expect(docs).toHaveText(['Dotaz 3', 'Dotaz 2']);
    await expect(editor).toHaveValue('SELECT 3');
    await docs.first().dragTo(projects.last());
    await expect(projects).toHaveText(['Two', 'Bez projektu', 'One']);
    await projects.last().click();
    await expect(connections).toHaveText(original);
    await projects.first().click();
    await expect(connections).toHaveText(reversed);
    await page.reload();
    await expect(projects).toHaveText(['Two', 'Bez projektu', 'One']);
    await expect(connections).toHaveText(reversed);
    await expect(docs).toHaveText(['Dotaz 3', 'Dotaz 2']);
    await expect(editor).toHaveValue('SELECT 3');
    await docs.last().click();
    await expect(editor).toHaveValue('SELECT 2');
  } finally {
    await page.request.delete('/api/connections/' + profile.id, { data: {} });
  }
});
