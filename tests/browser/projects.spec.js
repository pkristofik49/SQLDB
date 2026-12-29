import { test, expect } from './fixtures';

test('projects save accounts and open their connections', async ({ page }) => {
  const post = async (path, data) => {
    const result = await page.request.post('/api/' + path, { data });
    expect(result.ok()).toBe(true);
    return result.json();
  };
  const name = 'Release ' + Date.now();
  const { database } = await post('databases', {
    type: 'oracle',
    name,
    host: 'db.test',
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
      new Set([profile.id, profiles[0].id, 'demo-sqlite']),
    );
    await expect(pane.getByRole('link')).toHaveAttribute('href', jira);
    await expect(pane).toContainText('patch_100');
    await pane.getByText('GATEWAY[SALES]', { exact: false }).click();
    await expect(dialog.locator('input[type="password"]')).toBeVisible();
    await expect(dialog).toContainText('GATEWAY[SALES]');
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await pane.getByRole('button', { name, exact: true }).click();
    await expect(pane.locator('.project-account')).toHaveCount(3);
    await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
    await page.setViewportSize({ width: 390, height: 844 });
    await button('Edit project ' + name).click();
    await expect(dialog.getByLabel('Patch name')).toHaveValue('patch_100');
    await expect(dialog.locator('input[value="demo-sqlite"]')).toBeChecked();
    await page.screenshot({ path: 'test-results/mobile-project.png' });
    await dialog.getByLabel('Patch name').fill('patch_101');
    await button('Save project').click();
    await expect(pane).toContainText('patch_101');
    await button('Edit project ' + name).click();
    page.once('dialog', (prompt) => prompt.accept());
    await button('Delete project').click();
    await expect(pane.getByText(name)).toHaveCount(0);
    projectId = null;
  } finally {
    if (projectId)
      await page.request.delete('/api/projects/' + projectId, { data: {} });
    await page.request.delete('/api/databases/' + database.id, { data: {} });
  }
});
