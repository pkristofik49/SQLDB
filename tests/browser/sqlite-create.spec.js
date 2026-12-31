import { test, expect } from './fixtures';
import {
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('create SQLite in a chosen folder and write through its access', async ({
  page,
}) => {
  const parent = mkdtempSync(join(tmpdir(), 'sqldb-create-'));
  const name = 'SQLite ' + Date.now();
  const filename = join(parent, 'nová databáze.sqlite');
  const existing = join(parent, 'old.db');
  writeFileSync(existing, 'original');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const create = page.getByLabel('Vytvořit novou databázi SQLite');
  let database;
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const toolbar = page.locator('.editor-toolbar');
    const autoCommit = toolbar.getByRole('checkbox', { name: 'Autocommit' });
    const commit = toolbar.getByRole('button', { name: 'Commit', exact: true });
    const rollback = toolbar.getByRole('button', { name: 'Rollback' });
    await expect(autoCommit).toBeDisabled();
    await expect(commit).toBeDisabled();
    await expect(rollback).toBeDisabled();
    await button('Nová databáze').click();
    const modal = page.locator('.connection-settings[open]');
    await modal.getByLabel('Název databáze', { exact: true }).fill(name);
    await modal.locator('.database-option.sqlite').click();
    await expect(create).not.toBeChecked();
    await create.check();
    await expect(modal.getByLabel('Pouze pro čtení')).not.toBeChecked();
    await expect(modal.getByLabel('Autocommit')).not.toBeChecked();
    const path = modal.getByLabel('Cesta k souboru na serveru');
    await path.fill(existing);
    await button('Uložit databázi').click();
    await expect(modal.getByRole('alert')).toContainText('už existují');
    expect(readFileSync(existing, 'utf8')).toBe('original');
    await path.fill('nová databáze.sqlite');
    await button('Vybrat složku').click();
    const picker = page.locator('.directory-picker');
    const location = picker.getByLabel('Úplná cesta ke složce');
    await expect(button('Vybrat tuto složku')).toBeEnabled();
    await location.fill(parent);
    await button('Přejít').click();
    await button('Vybrat tuto složku').click();
    await expect(path).toHaveValue(filename);
    await expect(modal.getByRole('alert')).toHaveCount(0);
    await expect(path).toBeFocused();
    expect(existsSync(filename)).toBe(false);
    await modal.screenshot({ path: 'test-results/sqlite-create.png' });
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/databases') && response.status() === 201,
    );
    await button('Uložit databázi').click();
    database = (await (await saved).json()).database;
    await expect(modal).not.toBeVisible();
    expect(existsSync(filename)).toBe(true);
    await button('Upravit databázi ' + name).click();
    await expect(path).toHaveValue(filename);
    await expect(create).toHaveCount(0);
    await page.keyboard.press('Escape');
    const group = page.locator('[data-database-id="' + database.id + '"]');
    const account = group.locator('.connection-select');
    await account.click();
    await expect(account).toHaveAttribute('aria-pressed', 'true');
    await expect(group.locator('.account-connect')).toBeEnabled();
    await expect(page.locator('.worksheet-binding')).not.toContainText(name);
    await account.dblclick();
    await expect(page.locator('.worksheet-binding')).toContainText(name);
    await expect(page.locator('.write-label')).toHaveText('Ruční potvrzení');
    await expect(autoCommit).not.toBeChecked();
    await expect(commit).toBeEnabled();
    await expect(rollback).toBeEnabled();
    await toolbar.screenshot({ path: 'test-results/worksheet-tx.png' });
    const editor = page.locator('.code-input');
    await editor.fill(
      'CREATE TABLE sample(id INTEGER);\n' +
        'INSERT INTO sample VALUES (42);\nSELECT * FROM sample;',
    );
    await editor.press('Control+Home');
    await editor.press('F9');
    await expect(
      page.getByRole('cell', { name: '42', exact: true }),
    ).toBeVisible();
    await editor.fill(
      'ROLLBACK;\n' +
        "SELECT count(*) AS n FROM sqlite_schema WHERE name='sample';",
    );
    await editor.press('Control+Home');
    await editor.press('F9');
    await expect(
      page.getByRole('cell', { name: '0', exact: true }),
    ).toBeVisible();
    const run = async (sql) => {
      await editor.fill(sql);
      await editor.press('Control+Home');
      await editor.press('F9');
      await expect(toolbar.locator('.run-button')).toBeEnabled();
    };
    await run('CREATE TABLE sample(id INTEGER);');
    await autoCommit.click();
    await expect(autoCommit).not.toBeChecked();
    await expect(page.getByText(/Před zapnutím Autocommit/)).toBeVisible();
    await commit.click();
    await expect(page.getByText('Příkaz COMMIT byl proveden.')).toBeVisible();
    await run('INSERT INTO sample VALUES (39);\nSELECT * FROM sample;');
    const cell = (name) => page.getByRole('cell', { name, exact: true });
    await expect(cell('39')).toBeVisible();
    await page.locator('.new-tab-button').click();
    await expect(autoCommit).not.toBeChecked();
    await autoCommit.check();
    await expect(commit).toBeDisabled();
    await expect(rollback).toBeDisabled();
    await run('SELECT count(*) FROM sample;');
    await expect(cell('0')).toBeVisible();
    const tabs = page.locator('.query-tab').getByRole('tab');
    await tabs.first().click();
    await expect(autoCommit).not.toBeChecked();
    await rollback.click();
    await expect(page.getByText('Příkaz ROLLBACK byl proveden.')).toBeVisible();
    await expect(cell('39')).toBeVisible();
    await tabs.last().click();
    await expect(autoCommit).toBeChecked();
    await run('INSERT INTO sample VALUES (78);\nSELECT * FROM sample;');
    await expect(cell('78')).toBeVisible();
    await expect(cell('39')).toHaveCount(0);
  } finally {
    if (database)
      await page.request.delete('/api/databases/' + database.id, { data: {} });
    rmSync(parent, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('new SQLite creation is opt-in and cancel leaves no file', async ({
  page,
}) => {
  const parent = mkdtempSync(join(tmpdir(), 'sqldb-cancel-'));
  const filename = join(parent, 'cancel.sqlite');
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
    await page
      .getByRole('button', { name: 'New database', exact: true })
      .click();
    await page.setViewportSize({ width: 390, height: 844 });
    const dialog = page.locator('.connection-settings[open]');
    const sqlite = dialog.locator('.database-option.sqlite');
    await sqlite.click();
    const create = dialog.getByLabel('Create a new SQLite database');
    await create.check();
    await dialog.getByLabel('File path on server').fill(filename);
    await expect(dialog.getByLabel('Read only')).not.toBeChecked();
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
      0,
    );
    expect(
      await dialog.evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBe(0);
    await dialog.locator('.database-option.postgres').click();
    await sqlite.click();
    await expect(create).not.toBeChecked();
    await create.check();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    expect(existsSync(filename)).toBe(false);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
