import { test, expect } from './fixtures';

test('connection toolbar order persists and folders toggle', async ({
  page,
}) => {
  const path = '/api/settings/connectionToolbar';
  const settings = await (await page.request.get('/api/settings')).json();
  const header = page.locator('.connection-toolbar');
  const buttons = header.getByRole('button');
  const collapse = 'Sbalit všechny složky';
  const modal = page.getByRole('dialog');
  const button = (name) => modal.getByRole('button', { name, exact: true });
  const open = async () => {
    await page
      .locator('.activity-bottom')
      .getByRole('button', {
        name: 'Nastavení',
        exact: true,
      })
      .click();
    await button('Připojení').click();
  };
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await open();
    await button('Přidat oddělovač').click();
    await modal.getByLabel('Šablona názvu databáze').fill('DB: DATABASE_NAME');
    await button('Kategorie databází').click();
    await modal.getByLabel('Název kategorie').fill('UNSAVED');
    await button('Přidat kategorii').click();
    await button('Připojení').click();
    await expect(button('Oddělovač 1')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).not.toBeVisible();
    expect(await (await page.request.get('/api/settings')).json()).toEqual(
      settings,
    );
    await open();
    await expect(button('Oddělovač 1')).toHaveCount(0);
    await expect(modal.getByLabel('Šablona názvu databáze')).toHaveValue(
      settings.databaseLabel,
    );
    await button(collapse).dragTo(button('Zobrazovat kategorii databáze'));
    await expect(modal.locator('.order button').first()).toHaveAttribute(
      'title',
      collapse,
    );
    await expect(buttons.first()).not.toHaveAttribute('title', collapse);
    await button('Posunout ikonu doprava').click();
    await expect(modal.locator('.order button').nth(1)).toHaveAttribute(
      'title',
      collapse,
    );
    const items = modal.locator('.order button');
    const lines = header.locator('.toolbar-separator');
    await button('Přidat oddělovač').click();
    await expect(items.first()).toHaveAttribute('title', 'Oddělovač 1');
    await button('Přidat oddělovač').click();
    await expect(items.first()).toHaveAttribute('title', 'Oddělovač 2');
    await button('Oddělovač 1').dragTo(button('Zobrazovat lokaci databáze'));
    await expect(items.nth(4)).toHaveAttribute('title', 'Oddělovač 1');
    await button('Oddělovač 2').dragTo(button('Zobrazovat kategorii databáze'));
    await expect(items.nth(1)).toHaveAttribute('title', 'Oddělovač 2');
    await expect(lines).toHaveCount(0);
    await modal.screenshot({ path: 'test-results/toolbar.png' });
    await button('Uložit změny').click();
    await expect(lines).toHaveCount(2);
    await page.reload();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await expect(lines).toHaveCount(2);
    await expect(header.locator(':scope > :nth-child(2)')).toHaveRole(
      'separator',
    );
    await expect(header.locator(':scope > :nth-child(5)')).toHaveRole(
      'separator',
    );
    await page.locator('.connections-pane').screenshot({
      path: 'test-results/separators.png',
    });
    await expect(buttons.nth(1)).toHaveAttribute('title', collapse);
    await buttons.nth(1).click();
    await expect(page.locator('.folder-databases')).toHaveCount(0);
    await header.getByTitle('Rozbalit všechny složky').click();
    await expect(page.locator('.folder-databases').first()).toBeVisible();
    await header.getByTitle('Zobrazit seznam připojení').click();
    await expect(header.getByTitle(collapse)).toBeDisabled();
    await open();
    await button('Oddělovač 1').click();
    await button('Odebrat oddělovač').click();
    await expect(items).toHaveCount(8);
    await expect(button('Oddělovač 2')).toBeVisible();
    await button('Obnovit pořadí').click();
    await button('Uložit změny').click();
    await expect(lines).toHaveCount(0);
    await expect(buttons.nth(3)).toHaveAttribute('title', collapse);
  } finally {
    await page.request.put(path, {
      data: { value: settings.connectionToolbar },
    });
  }
});

test('the Connections header has two creation icons', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
  const pane = page.locator('.connections-pane');
  const header = pane.locator('.sidebar-section-heading');
  await expect(pane.locator('.connection-create-actions')).toHaveCount(0);
  await expect(pane.getByText('Quick connection')).toHaveCount(0);
  await pane.screenshot({ path: 'test-results/directories.png' });
  for (const name of ['New directory', 'New database']) {
    const icon = header.getByRole('button', { name, exact: true });
    await expect(icon).toHaveAttribute('title', name);
    await expect(icon).toHaveText('');
    await expect(icon.locator('svg')).toBeVisible();
    await icon.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('.explorer-pane')).toBeVisible();
    await expect(page.locator('.projects-pane')).toBeVisible();
  }
});

test('dismissing creation dialogs preserves the sidebar', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const explorer = page.locator('.explorer-pane');
  const projects = page.locator('.projects-pane');
  const search = explorer.getByRole('textbox');
  const header = page.locator('.connections-pane .sidebar-section-heading');
  const dialog = page.getByRole('dialog');
  await projects.getByRole('button', { name: 'Rozbalit projekty' }).click();
  await expect(projects).not.toHaveClass(/moving-pane/);
  await search.fill('customers');
  const bounds = await explorer.boundingBox();
  for (const [name, action] of [
    ['Nová databáze', 'Zavřít'],
    ['Nová databáze', 'Zrušit'],
    ['Nová složka', 'Zrušit'],
  ]) {
    await header.getByRole('button', { name, exact: true }).click();
    await dialog.getByRole('button', { name: action, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(search).toHaveValue('customers');
    await expect(projects.locator('.projects-content')).toBeVisible();
    expect(await explorer.boundingBox()).toEqual(bounds);
  }
});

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
        .getByRole('button', { name: 'Nová složka', exact: true })
        .click();
      await dialog.getByLabel('Název složky', { exact: true }).fill(name);
      await dialog.getByRole('button', { name: 'Uložit složku' }).click();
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
        name: `Složka databáze ${demo.databaseName}`,
        exact: true,
      });
    await chooseGroup().selectOption(groupIds[0]);
    const actions = (row) =>
      row
        .locator('.hierarchy-actions > button')
        .evaluateAll((buttons) =>
          buttons.map((button) => button.getBoundingClientRect().right),
        );
    const folderActions = await actions(
      first.locator('.database-folder-heading'),
    );
    const dbActions = await actions(
      database.locator('.database-group-heading'),
    );
    expect(folderActions).toEqual([dbActions[0], ...dbActions.slice(2)]);
    await expect(
      first.locator(`[data-database-id="${demo.databaseId}"]`),
    ).toHaveCount(1);
    await expect(database.locator('.connection-select .live-dot')).toHaveCount(
      1,
    );
    await first
      .getByRole('button', {
        name: `Upravit složku ${firstName}`,
        exact: true,
      })
      .click();
    await dialog.getByLabel('Název složky').fill(firstName + ' renamed');
    await dialog.getByRole('button', { name: 'Uložit složku' }).click();
    await expect(dialog).not.toBeVisible();
    await chooseGroup().selectOption(groupIds[1]);
    await expect(
      second.locator(`[data-database-id="${demo.databaseId}"]`),
    ).toHaveCount(1);
    await second
      .getByRole('button', {
        name: `Odstranit složku ${secondName}`,
        exact: true,
      })
      .click();
    await page.locator('.action-dialog .primary').click();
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
        name: `Přidat databázi do složky ${firstName} renamed`,
        exact: true,
      })
      .click();
    await dialog
      .getByLabel('Název databáze', { exact: true })
      .fill(`Grouped database ${suffix}`);
    await dialog.locator('.database-engine select').selectOption('sqlite');
    await expect(
      dialog.getByLabel('Složka databáze', { exact: true }),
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
