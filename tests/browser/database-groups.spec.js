import { test, expect } from './fixtures';

test('custom folders organize live databases without reconnecting', async ({
  page,
}) => {
  const suffix = Date.now();
  const firstName = `Customer ${suffix}`,
    secondName = `Testing ${suffix}`;
  const groupIds = [];
  let createdDatabase;
  const profiles = await (await page.request.get('/api/connections')).json();
  const demo = profiles.find((item) => item.id === 'demo-sqlite');
  try {
    const connection = page.waitForResponse((response) =>
      response.url().endsWith('/connections/demo-sqlite/connect'),
    );
    await page.goto('/');
    const { sessionId } = await (await connection).json();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const dialog = page.getByRole('dialog');
    for (const name of [firstName, secondName]) {
      await page
        .getByRole('button', { name: 'Nová skupina', exact: true })
        .click();
      await dialog.getByLabel('Název skupiny', { exact: true }).fill(name);
      await dialog.getByRole('button', { name: 'Uložit skupinu' }).click();
      await expect(dialog).not.toBeVisible();
      const groups = await (
        await page.request.get('/api/database-groups')
      ).json();
      groupIds.push(groups.find((item) => item.name === name).id);
    }
    const database = page.locator(`[data-database-id="${demo.databaseId}"]`);
    const first = page.locator(`[data-group-id="${groupIds[0]}"]`);
    const second = page.locator(`[data-group-id="${groupIds[1]}"]`);
    const chooseGroup = () =>
      database.getByRole('combobox', {
        name: `Skupina databáze ${demo.databaseName}`,
        exact: true,
      });
    await chooseGroup().selectOption(groupIds[0]);
    await expect(
      first.locator(`[data-database-id="${demo.databaseId}"]`),
    ).toHaveCount(1);
    await expect(database.locator('.connection-select .live-dot')).toHaveCount(
      1,
    );
    await first
      .getByRole('button', {
        name: `Upravit skupinu ${firstName}`,
        exact: true,
      })
      .click();
    await dialog.getByLabel('Název skupiny').fill(firstName + ' renamed');
    await dialog.getByRole('button', { name: 'Uložit skupinu' }).click();
    await expect(dialog).not.toBeVisible();
    await chooseGroup().selectOption(groupIds[1]);
    await expect(
      second.locator(`[data-database-id="${demo.databaseId}"]`),
    ).toHaveCount(1);
    page.once('dialog', (confirmation) => confirmation.accept());
    await second
      .getByRole('button', {
        name: `Odstranit skupinu ${secondName}`,
        exact: true,
      })
      .click();
    await expect(
      page
        .locator('[data-group-id="ungrouped"]')
        .locator(`[data-database-id="${demo.databaseId}"]`),
    ).toHaveCount(1);
    await expect(database.locator('.connection-select .live-dot')).toHaveCount(
      1,
    );
    const query = page.waitForRequest((request) =>
      request.url().endsWith(`/sessions/${sessionId}/query`),
    );
    const editor = page.getByRole('textbox', { name: 'SQL editor' });
    await editor.fill("SELECT 'same session' AS marker;");
    await editor.press('Control+Enter');
    await query;
    await expect(
      page.getByRole('cell', { name: 'same session', exact: true }),
    ).toBeVisible();
    await first
      .getByRole('button', {
        name: `Přidat databázi do skupiny ${firstName} renamed`,
        exact: true,
      })
      .click();
    await dialog
      .getByLabel('Název databáze', { exact: true })
      .fill(`Grouped database ${suffix}`);
    await dialog.locator('.database-option.sqlite').click();
    await expect(
      dialog.getByLabel('Skupina databáze', { exact: true }),
    ).toHaveValue(groupIds[0]);
    await dialog.getByLabel('Cesta k souboru na serveru').fill(demo.filename);
    await dialog.getByRole('button', { name: 'Uložit databázi' }).click();
    await expect(dialog).not.toBeVisible();
    const databases = await (await page.request.get('/api/databases')).json();
    createdDatabase = databases.find(
      (item) => item.name === `Grouped database ${suffix}`,
    );
    expect(createdDatabase.groupId).toBe(groupIds[0]);
    await first.locator('.database-folder-toggle').click();
    await expect(first.locator('.database-group')).toHaveCount(0);
    await first.locator('.database-folder-toggle').click();
    await expect(first.locator('.database-group')).toHaveCount(1);
    await page.screenshot({
      path: 'test-results/database-groups.png',
      fullPage: true,
    });
    await page.reload();
    await expect(first.locator('.database-group')).toHaveCount(1);
    await expect(first.locator('.database-folder-toggle')).toContainText(
      firstName + ' renamed',
    );
  } finally {
    if (createdDatabase)
      await page.request.delete(`/api/databases/${createdDatabase.id}`, {
        data: {},
      });
    for (const id of groupIds)
      await page.request.delete(`/api/database-groups/${id}`, { data: {} });
  }
});
