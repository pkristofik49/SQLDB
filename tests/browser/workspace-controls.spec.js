import { test, expect } from './fixtures';

test('settings persist in SQLite and apply to every SQL editor', async ({
  page,
}) => {
  const initial = await (await page.request.get('/api/settings')).json();
  const reset = (key, value) =>
    page.request.put('/api/settings/' + key, { data: { value } });
  const button = page.locator('.activity-bottom').getByRole('button', {
    name: 'Nastavení',
    exact: true,
  });
  const dialog = page.getByRole('dialog', { name: 'Nastavení' });
  const example = dialog.getByRole('switch', { name: 'Ukázkové nastavení' });
  const editorTab = dialog.getByRole('button', { name: 'SQL editor' });
  const numbers = dialog.getByRole('switch', {
    name: 'Zobrazovat čísla řádků',
  });
  const gutter = page.locator('.editor-gutter');
  const field = page.locator('.code-input');
  const change = async (control) => {
    await control.click();
    await expect(control).toBeEnabled();
  };
  try {
    await reset('example', false);
    await reset('showLineNumbers', true);
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await expect(gutter).toContainText('123');
    const before = await gutter.boundingBox();
    await button.click();
    await dialog.getByRole('button', { name: 'Obecné' }).click();
    await expect(example).toBeFocused();
    await change(example);
    await expect(example).toBeChecked();
    await editorTab.click();
    await expect(numbers).toBeChecked();
    await change(numbers);
    await expect(numbers).not.toBeChecked();
    await dialog.screenshot({ path: 'test-results/settings-editor.png' });
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(gutter).toHaveText('');
    expect((await gutter.boundingBox()).width).toBeLessThan(before.width);
    await page.locator('.new-tab-button').click();
    await expect(gutter).toHaveText('');
    const sql = '\n'.repeat(50) + 'SELECT 1;\nSELECT missing;';
    await field.fill(sql);
    await field.press('Control+Home');
    await field.press('F9');
    const failed = page.locator('.statement-mark.failed');
    await expect(failed).toBeInViewport();
    await expect(page.locator('.statement-mark.succeeded')).toBeInViewport();
    await expect(gutter).toHaveText('');
    await page.reload();
    await expect(field).toHaveValue(sql);
    await expect(page.locator('.line-numbers')).toHaveCount(0);
    await button.click();
    await expect(example).toBeChecked();
    await editorTab.click();
    await expect(numbers).not.toBeChecked();
    await change(numbers);
    await dialog.locator('footer button').click();
    await expect(gutter).toContainText('5152');
    await page.locator('.query-tab').first().getByRole('tab').click();
    await expect(gutter).toContainText('123');
  } finally {
    for (const [key, value] of Object.entries(initial)) await reset(key, value);
  }
});

test('failed settings changes restore the saved value', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('.activity-bottom')
    .getByRole('button', {
      name: 'Nastavení',
      exact: true,
    })
    .click();
  const dialog = page.locator('.app-settings');
  await dialog.getByRole('button', { name: 'SQL editor' }).click();
  const numbers = dialog.getByRole('switch', {
    name: 'Zobrazovat čísla řádků',
  });
  await expect(numbers).toBeChecked();
  await page.route('**/api/settings/showLineNumbers', (route) =>
    route.fulfill({ status: 400, json: { error: 'Cannot save' } }),
  );
  await numbers.click();
  await expect(dialog.getByRole('alert')).toHaveText('Cannot save');
  await expect(numbers).toBeChecked();
  await expect(page.locator('.line-numbers')).toBeVisible();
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
