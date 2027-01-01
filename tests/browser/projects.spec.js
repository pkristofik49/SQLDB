import { test, expect } from './fixtures';
import { existsSync, mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('opening, saving and collapsing projects keeps others open', async ({
  page,
}) => {
  const ids = [];
  const first = 'First ' + Date.now();
  const second = 'Second ' + Date.now();
  const pane = page.locator('.projects-pane');
  const button = (name) => pane.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: 'Uložit projekt' });
  const details = pane.locator('.project-details');
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    for (const name of [first, second]) {
      await button('Nový projekt').click();
      await dialog.getByLabel('Název projektu').fill(name);
      const saved = page.waitForResponse(
        (res) => res.url().endsWith('/projects') && res.status() === 201,
      );
      await save.click();
      ids.push((await (await saved).json()).id);
      await expect(button(name)).toHaveAttribute('aria-expanded', 'true');
    }
    await expect(details).toHaveCount(2);
    await button(first).click();
    await expect(button(first)).toHaveAttribute('aria-expanded', 'false');
    await expect(button(second)).toHaveAttribute('aria-expanded', 'true');
    await expect(details).toHaveCount(1);
    await button(first).click();
    await expect(details).toHaveCount(2);
    await button('Upravit projekt ' + second).click();
    await dialog.getByLabel('Název patche').fill('patch_2');
    await save.click();
    await expect(details).toHaveCount(2);
    await expect(pane).toContainText('patch_2');
    await button(second).click();
    await expect(button(first)).toHaveAttribute('aria-expanded', 'true');
    await expect(details).toHaveCount(1);
  } finally {
    for (const id of ids)
      await page.request.delete('/api/projects/' + id, { data: {} });
  }
});

test('projects share connections and toggle proxies separately', async ({
  page,
}) => {
  page.setDefaultTimeout(5000);
  const post = async (path, data) => {
    const response = await page.request.post('/api/' + path, { data });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const name = 'Accounts ' + Date.now();
  const { database } = await post('databases', {
    name,
    type: 'oracle',
    host: 'db.test',
    database: 'TEST',
  });
  const projects = [];
  try {
    const { profile: user } = await post(`databases/${database.id}/users`, {
      username: 'PROJECT_USER',
      password: 'stored',
      savePassword: true,
    });
    const {
      profiles: [proxy],
    } = await post(`connections/${user.id}/proxies`, {
      schemas: ['SALES'],
    });
    for (const profile of [user, proxy]) {
      await page.route(
        `**/connections/${profile.id}/connect`,
        async (route) => {
          const { sessionId } = await post(
            'connections/demo-sqlite/connect',
            {},
          );
          await route.fulfill({ json: { sessionId, profile } });
        },
      );
    }
    for (const suffix of ['A', 'B']) {
      projects.push(
        await post('projects', {
          name: name + suffix,
          connectionIds: [user.id, proxy.id],
        }),
      );
    }
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const pane = page.locator('.projects-pane');
    await pane.getByRole('button', { name: 'Rozbalit projekty' }).click();
    for (const project of projects)
      await pane
        .getByRole('button', { name: project.name, exact: true })
        .click();
    const tree = page.locator(`[data-database-id="${database.id}"]`);
    const rows = (profile) =>
      pane.locator('.project-connection').filter({
        has: page.getByText(profile.name, { exact: true }),
      });
    const accounts = rows(user);
    const proxies = rows(proxy);
    await expect(pane.locator('.account-connect')).toHaveCount(4);
    const first = pane.locator('.project-name strong').first();
    const binding = page.locator('.worksheet-binding');
    const editor = page.locator('.code-input');
    await editor.fill('SELECT 123;');
    await proxies.first().locator('.account-connect').click();
    const activeProject = page.locator('.project-tabs [aria-selected=true]');
    await expect(proxies.locator('.live-dot')).toHaveCount(2);
    await expect(activeProject).toHaveText('Bez projektu');
    await expect(binding).toContainText('Demo');
    await expect(editor).toHaveValue('SELECT 123;');
    const projectRow = proxies.first().locator('.project-account');
    await projectRow.click();
    await expect(projectRow).toHaveAttribute('aria-pressed', 'true');
    await expect(
      pane.locator('.project-account[aria-pressed=true]'),
    ).toHaveCount(1);
    await expect(activeProject).toHaveText('Bez projektu');
    await expect(editor).toHaveValue('SELECT 123;');
    await projectRow.dblclick();
    await expect(activeProject).toHaveText(await first.innerText());
    await expect(
      page.locator('.connection-tab[aria-selected=true]'),
    ).toContainText('PROJECT_USER[SALES]');
    await expect(proxies.locator('.live-dot')).toHaveCount(2);
    await expect(proxies.first().locator('.live-dot')).toBeVisible();
    await expect(proxies.locator('.account-disconnect')).toHaveCount(2);
    await expect(accounts.locator('.live-dot')).toHaveCount(0);
    await expect(tree.locator('.live-dot')).toHaveCount(1);
    await expect(proxies.first().locator('.account-disconnect')).toBeEnabled();
    await pane.screenshot({ path: 'test-results/project-connections.png' });
    await editor.fill('SELECT 456;');
    await tree.locator('.account-connect').click();
    await expect(accounts.locator('.live-dot')).toHaveCount(2);
    await expect(activeProject).toHaveText(await first.innerText());
    await expect(binding).toContainText('PROJECT_USER[SALES]');
    await expect(editor).toHaveValue('SELECT 456;');
    await expect(proxies.locator('.live-dot')).toHaveCount(2);
    await proxies.last().locator('.account-disconnect').click();
    await expect(proxies.locator('.account-connect')).toHaveCount(2);
    await expect(proxies.locator('.live-dot')).toHaveCount(0);
    await expect(tree.locator('.live-dot')).toHaveCount(1);
    await expect(accounts.locator('.live-dot')).toHaveCount(2);
    await expect(binding).toContainText('PROJECT_USER[SALES]');
    await expect(binding).toContainText('Odpojeno');
    await expect(editor).toHaveValue('SELECT 456;');
    const account = tree.locator('.connection-select').first();
    await account.click();
    await expect(account).toHaveAttribute('aria-pressed', 'true');
    await expect(projectRow).toHaveAttribute('aria-pressed', 'false');
    await expect(editor).toHaveValue('SELECT 456;');
    await expect(activeProject).toHaveText(await first.innerText());
    await account.dblclick();
    await expect(activeProject).toHaveText('Bez projektu');
    await expect(binding).toContainText(user.name);
    await tree.locator('.account-disconnect').click();
    await expect(pane.locator('.live-dot')).toHaveCount(0);
    await expect(pane.locator('.account-connect')).toHaveCount(4);
  } finally {
    for (const project of projects)
      await page.request.delete('/api/projects/' + project.id, { data: {} });
    await page.request.delete('/api/databases/' + database.id, { data: {} });
  }
});

test('projects save accounts and open their connections', async ({ page }) => {
  const post = async (path, data) => {
    const result = await page.request.post('/api/' + path, { data });
    expect(result.ok()).toBe(true);
    return result.json();
  };
  const name = 'Release ' + Date.now();
  const host = `db-${Date.now()}.test`;
  const { database } = await post('databases', {
    type: 'oracle',
    name,
    host,
    database: 'TEST',
  });
  let projectId;
  try {
    const users = `databases/${database.id}/users`;
    const { profile } = await post(users, { username: 'GATEWAY' });
    const { profiles } = await post(`connections/${profile.id}/proxies`, {
      schemas: ['SALES'],
    });
    await post(users, { username: 'OTHER' });
    const legacy = await post('connections', {
      type: 'oracle',
      name: 'LEGACY',
      username: 'LEGACY',
      host,
      database: 'TEST',
    });
    expect(legacy.databaseId).toBe(database.id);
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const pane = page.locator('.projects-pane');
    const dialog = page.getByRole('dialog');
    const button = (name) => page.getByRole('button', { name, exact: true });
    await button('Nový projekt').click();
    await expect(button('Uložit projekt')).toBeDisabled();
    await dialog.getByLabel('Název projektu').fill(name);
    const jira = 'https://jira.example.com/browse/ABC-123';
    await dialog.getByLabel('Odkaz na JIRA').fill(jira);
    await dialog.getByLabel('Název patche').fill('patch_100');
    const search = dialog.getByRole('searchbox');
    await search.fill(name);
    await expect(
      dialog.locator('.project-database .database-icon'),
    ).toHaveAttribute('data-type', 'oracle');
    const group = dialog.getByRole('checkbox', { name: /Všechna/ });
    await group.check();
    await dialog.getByLabel('OTHER', { exact: true }).uncheck();
    await expect(group).toHaveJSProperty('indeterminate', true);
    await page.screenshot({ path: 'test-results/new-project.png' });
    await search.fill('GATEWAY[SALES]');
    await expect(dialog.getByLabel('OTHER', { exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('GATEWAY[SALES]')).toBeChecked();
    await search.fill('E-shop');
    await dialog.locator('input[value="demo-sqlite"]').check();
    const response = page.waitForResponse(
      (res) => res.url().endsWith('/projects') && res.status() === 201,
    );
    await button('Uložit projekt').click();
    const project = await (await response).json();
    projectId = project.id;
    expect(new Set(project.connectionIds)).toEqual(
      new Set([profile.id, profiles[0].id, legacy.id, 'demo-sqlite']),
    );
    await expect(pane.getByRole('link')).toHaveAttribute('href', jira);
    await expect(pane).toContainText('patch_100');
    await expect(
      pane.locator('.database-icon[data-type="oracle"]'),
    ).toHaveCount(3);
    await expect(
      pane.locator('.database-icon[data-type="sqlite"]'),
    ).toHaveCount(1);
    for (const login of ['GATEWAY', 'GATEWAY[SALES]', 'LEGACY']) {
      const label = `${name} · ${login}`;
      await expect(button('Oracle ' + label)).toHaveAttribute('title', label);
    }
    await expect(
      pane.getByRole('button', { name: 'SQLite Demo · E-shop', exact: true }),
    ).toBeVisible();
    const proxy = button(`Oracle ${name} · GATEWAY[SALES]`);
    await proxy.click();
    await expect(proxy).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog).toHaveCount(0);
    await proxy.dblclick();
    await expect(dialog.locator('input[type="password"]')).toBeVisible();
    await expect(dialog).toContainText('GATEWAY[SALES]');
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await pane.getByRole('button', { name, exact: true }).click();
    await expect(pane.locator('.project-account')).toHaveCount(4);
    await expect(button(`Oracle ${name} · LEGACY`)).toBeVisible();
    await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
    await page.setViewportSize({ width: 390, height: 844 });
    await button('Edit project ' + name).click();
    await expect(dialog.getByLabel('Patch name')).toHaveValue('patch_100');
    await expect(dialog.locator('input[value="demo-sqlite"]')).toBeChecked();
    await expect(button('Save project')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: 'test-results/mobile-project.png' });
    await dialog.getByLabel('Patch name').fill('patch_101');
    await button('Save project').click();
    await expect(pane).toContainText('patch_101');
    await button('Edit project ' + name).click();
    await button('Delete project').click();
    await page.locator('.action-dialog .primary').click();
    await expect(pane.getByText(name)).toHaveCount(0);
    projectId = null;
  } finally {
    if (projectId)
      await page.request.delete('/api/projects/' + projectId, { data: {} });
    await page.request.delete('/api/databases/' + database.id, { data: {} });
  }
});

test('project folder selection, opening and detaching', async ({ page }) => {
  const name = 'Folder ' + Date.now();
  const parent = mkdtempSync(join(tmpdir(), 'SQLDB '));
  const folder = join(parent, 'Složka & SQL');
  const pane = page.locator('.projects-pane');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const field = page.getByLabel('Místní složka');
  let projectId;
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await button('Nový projekt').click();
    await page.getByLabel('Název projektu').fill(name);
    await field.fill('relative/path');
    await button('Uložit projekt').click();
    await expect(page.getByRole('alert')).toContainText('Složka');
    await field.fill('');
    await button('Vybrat složku').click();
    const picker = page.getByRole('dialog', { name: 'Vybrat složku' });
    const location = picker.getByLabel('Úplná cesta ke složce');
    await expect(picker).toBeVisible();
    await expect(button('Vybrat tuto složku')).toBeEnabled();
    await expect(location).not.toHaveValue('');
    await location.fill(parent);
    await button('Přejít').click();
    await expect(location).toHaveValue(parent);
    await picker.getByRole('button', { name: 'Nová složka' }).click();
    const newName = picker.getByRole('textbox', { name: 'Název nové složky' });
    await expect(newName).toBeFocused();
    await expect(button('Vytvořit')).toBeDisabled();
    await newName.fill('Složka & SQL');
    await newName.press('Enter');
    await expect(location).toHaveValue(folder);
    await expect(button('Vybrat tuto složku')).toBeFocused();
    expect(existsSync(folder)).toBe(true);
    await button('O úroveň výš').click();
    await expect(button('Složka & SQL')).toBeVisible();
    await page.screenshot({ path: 'test-results/directory-picker.png' });
    await picker.getByRole('button', { name: 'Nová složka' }).click();
    await newName.fill('Složka & SQL');
    await button('Vytvořit').click();
    await expect(picker.getByRole('alert')).toContainText('již existuje');
    await expect(location).toHaveValue(parent);
    await page.screenshot({ path: 'test-results/directory-duplicate.png' });
    await page.keyboard.press('Escape');
    await expect(newName).toBeHidden();
    await expect(picker).toBeVisible();
    await button('Složka & SQL').click();
    await expect(location).toHaveValue(folder);
    await expect(picker).toContainText('žádné podsložky');
    await button('O úroveň výš').click();
    await expect(button('Složka & SQL')).toBeVisible();
    await location.fill(folder);
    await location.press('Enter');
    await button('Vybrat tuto složku').click();
    await expect(picker).toBeHidden();
    await expect(field).toHaveValue(folder);
    await button('Vybrat složku').click();
    await expect(picker).toContainText('žádné podsložky');
    await button('O úroveň výš').click();
    await expect(button('Složka & SQL')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(field).toBeEnabled();
    await expect(field).toHaveValue(folder);
    const saved = page.waitForResponse(
      (res) => res.url().endsWith('/projects') && res.status() === 201,
    );
    await button('Uložit projekt').click();
    projectId = (await (await saved).json()).id;
    const link = pane.locator('.project-folder');
    await expect(link).toHaveAttribute('title', folder);
    const url = '/api/projects/' + projectId + '/open-directory';
    await page.route('**' + url, (route) =>
      route.fulfill({ json: { ok: true } }),
    );
    const opened = page.waitForRequest((req) => req.url().endsWith(url));
    await link.click();
    expect((await opened).method()).toBe('POST');
    await page.reload();
    await button('Upravit projekt ' + name).click();
    await expect(field).toHaveValue(folder);
    await expect(button('Uložit projekt')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: 'test-results/project-directory.png' });
    await button('Odpojit složku').click();
    await expect(field).toHaveValue('');
    await button('Uložit projekt').click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(link).toHaveCount(0);
    const missing = await page.request.post(url, { data: {} });
    expect(missing.status()).toBe(400);
  } finally {
    if (projectId)
      await page.request.delete('/api/projects/' + projectId, { data: {} });
    if (existsSync(folder)) rmdirSync(folder);
    rmdirSync(parent);
  }
});

test('Choose folder opens immediately even if loading stalls', async ({
  page,
}) => {
  let release;
  const pending = new Promise((resolve) => (release = resolve));
  await page.clock.install();
  await page.route('**/api/projects/directories', async (route) => {
    await pending;
    await route.abort();
  });
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'New project' }).click();
    const name = page.getByLabel('Project name');
    await name.fill('Keep this draft');
    await page.getByRole('button', { name: 'Choose folder' }).click();
    const picker = page.getByRole('dialog', { name: 'Choose folder' });
    await expect(picker).toBeVisible();
    await expect(
      picker.getByRole('button', { name: 'New folder' }),
    ).toBeDisabled();
    await expect(picker.getByRole('status')).toContainText('Loading');
    await page.clock.fastForward(11000);
    await expect(picker.getByRole('alert')).toContainText('too long');
    await picker.getByRole('button', { name: 'Go', exact: true }).click();
    await expect(picker.getByRole('status')).toContainText('Loading');
    await picker.getByRole('button', { name: 'Cancel' }).click();
    await expect(picker).toBeHidden();
    await expect(name).toHaveValue('Keep this draft');
  } finally {
    release();
  }
});
