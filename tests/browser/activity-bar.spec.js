import { test, expect } from './fixtures';

test.use({ appLocale: '' });

test('left bar fits without scrollbars at each layout width', async ({
  page,
}) => {
  await page.goto('/');
  const rail = page.locator('.activity-bar');
  const items = rail.locator('.activity-main');
  await expect(rail.locator('.server-status')).toBeVisible();
  for (const width of [1280, 800, 390]) {
    await page.setViewportSize({ width, height: 620 });
    for (const area of [rail, items]) {
      await expect(area).toHaveCSS('overflow-x', 'hidden');
      expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
        0,
      );
    }
    await expect(items).toHaveCSS('scrollbar-width', 'none');
    await expect(rail.locator('.user-avatar')).toBeInViewport({ ratio: 1 });
  }
});

test('installation uses the browser prompt independently of help', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.addEventListener('beforeinstallprompt', (event) => {
      if (event.isTrusted) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    });
  });
  await page.goto('/');
  const install = page.locator('.activity-bottom').getByRole('button', {
    name: 'Install app',
    exact: true,
  });
  const dialog = page.locator('.install-modal');
  const help = page.locator('.help-modal');
  await install.click();
  await expect(dialog).toBeVisible();
  await expect(help).toBeHidden();
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.prompt = async () => {
      document.body.dataset.prompted = 'yes';
    };
    window.dispatchEvent(event);
  });
  await dialog.getByRole('button', { name: 'Install app' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-prompted', 'yes');
  await expect(dialog).toBeHidden();
  await expect(help).toBeHidden();
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.prompt = async () => window.dispatchEvent(new Event('appinstalled'));
    window.dispatchEvent(event);
  });
  await install.click();
  await expect(install).toHaveCount(0);
  await expect(help).toBeHidden();
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await expect(help).toBeVisible();
});

test('left bar drafts, separators, visibility and order', async ({ page }) => {
  const saved = await (await page.request.get('/api/settings')).json();
  const path = '/api/settings/activityBar';
  const open = async () => {
    await page.locator('.activity-bottom button').first().click();
    await page.getByRole('button', { name: 'Left bar', exact: true }).click();
  };
  const bar = page.locator('.activity-main');
  const rows = page.locator('.bar-row');
  const network = bar.locator('[data-item="network"]');
  try {
    await page.goto('/');
    await expect(network).toBeVisible();
    await open();
    await rows.nth(5).locator('input').uncheck();
    await page.locator('.app-settings').getByText('Cancel').click();
    await expect(network).toBeVisible();
    await open();
    await rows.nth(5).locator('input').uncheck();
    await rows.nth(2).dragTo(rows.first());
    await expect(rows.first()).toContainText('Projects');
    const add = page.getByText('Add separator', { exact: true });
    await add.click();
    await add.click();
    await rows.first().getByTitle('Move down').click();
    await rows.first().dragTo(rows.nth(2));
    await rows.first().locator('input').uncheck();
    await expect(bar.locator('.bar-divider')).toHaveCount(0);
    await page.getByText('Save changes', { exact: true }).click();
    await expect(network).toHaveCount(0);
    await page.reload();
    await expect(bar.locator('.bar-divider')).toHaveCount(1);
    await expect(bar.locator('button').first()).toHaveAttribute(
      'data-item',
      'projects',
    );
    await expect(network).toHaveCount(0);
    await open();
    await expect(rows.first().locator('input')).not.toBeChecked();
    await rows.first().locator('input').check();
    await page.getByText('Save changes', { exact: true }).click();
    await expect(bar.locator('.bar-divider')).toHaveCount(2);
    await open();
    await rows.first().locator('input').uncheck();
    await rows.first().getByTitle('Remove separator').click();
    await expect(rows).toHaveCount(8);
    await page.getByText('Save changes', { exact: true }).click();
    await expect(bar.locator('.bar-divider')).toHaveCount(1);
    await open();
    await page.getByText('Restore default bar').click();
    await expect(rows).toHaveCount(7);
    await page.getByText('Save changes', { exact: true }).click();
    await expect(network).toBeVisible();
  } finally {
    await page.request.put(path, { data: { value: saved.activityBar } });
  }
});

test('only enabled section icons allow matching sidebar panels', async ({
  page,
}) => {
  const saved = await (await page.request.get('/api/settings')).json();
  const panels = page.locator('.sidebar-panes > section');
  const dialog = page.locator('.app-settings');
  const settings = async () => {
    await page.locator('.activity-bottom button').first().click();
    await dialog.getByText('Left bar', { exact: true }).first().click();
  };
  const check = (name) => dialog.getByRole('checkbox', { name, exact: true });
  const save = () => dialog.getByText('Save changes').click();
  const project = {
    id: '123',
    name: 'Example',
    directory: 'example',
    connectionIds: [],
  };
  await page.route('**/api/projects', (route) =>
    route.fulfill({ json: [project] }),
  );
  await page.route('**/api/projects/123/files', (route) =>
    route.fulfill({
      json: { entries: [{ name: 'readme.txt', folder: false }] },
    }),
  );
  try {
    await page.goto('/');
    await page.locator('[data-item="files"]').click();
    await expect(panels).toHaveCount(4);
    await settings();
    await check('Projects').uncheck();
    await dialog.getByText('Cancel').click();
    await expect(panels).toHaveCount(4);
    await settings();
    await check('Projects').uncheck();
    await save();
    await expect(panels).toHaveCount(3);
    await page.reload();
    await expect(page.locator('[data-item="projects"]')).toHaveCount(0);
    await expect(page.locator('.projects-pane')).toHaveCount(0);
    await expect(page.getByText('readme.txt')).toBeVisible();
    await settings();
    for (const name of [
      'Connections',
      'Database explorer',
      'File Explorer',
      'File Explorer 2',
    ])
      await check(name).uncheck();
    await save();
    await expect(page.locator('.manage-button')).toHaveCount(0);
    await expect(panels).toHaveCount(0);
    await expect(page.locator('.empty-panes')).toContainText('Settings');
    await settings();
    await check('Projects').check();
    await save();
    await page.locator('[data-item="projects"]').click();
    await page.locator('.projects-pane .pane-toggle').click();
    await expect(
      page.getByText('Example', { exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.locator('.project-row [title="File Explorer"]'),
    ).toHaveCount(0);
  } finally {
    await page.request.put('/api/settings/activityBar', {
      data: { value: saved.activityBar },
    });
  }
});

test('server status reflects API failures and recovery', async ({ page }) => {
  await page.goto('/');
  const status = page.locator('.server-status');
  const dot = status.locator('.status-dot');
  await expect(status.locator('.user-avatar')).toHaveText('L');
  await expect(status).toHaveAttribute('data-reachable', 'true');
  for (const theme of ['dark', 'lightBlue', 'darkPlum']) {
    await page.locator('.theme-picker select').selectOption(theme);
    const accent = await page
      .locator('.brand-accent')
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    await expect(dot).toHaveCSS('background-color', accent);
  }
  const connected = await dot.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  const url = '**/api/health?ping=1';
  await page.route(url, (route) => route.abort());
  await status.click();
  await expect(status).toHaveAttribute('data-reachable', 'false');
  await expect(dot).toHaveCSS('background-color', 'rgb(229, 57, 53)');
  await page.unroute(url);
  await status.click();
  await expect(status).toHaveAttribute('data-reachable', 'true');
  await expect(dot).toHaveCSS('background-color', connected);
});

test('SQLDB Explorer branding and standalone install button', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveTitle('SQLDB Explorer');
  await expect(page.locator('.app-name')).toHaveText('SQLDB Explorer');
  await expect(
    page.locator('.breadcrumbs > svg, .breadcrumb-slash'),
  ).toHaveCount(0);
  await expect(page.locator('.breadcrumbs')).not.toContainText('Workspace');
  const install = page.getByRole('button', { name: 'Install app' });
  await expect(install).toBeVisible();
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  const title = page.locator('.editor-brand');
  await expect(title).toHaveText('SQLDB Explorer');
  for (const theme of [
    'dark',
    'light',
    'darkBlue',
    'lightBlue',
    'darkPlum',
    'lightPlum',
  ]) {
    await page.locator('.theme-picker select').selectOption(theme);
    for (const part of ['', ' .brand-accent']) {
      const color = await page
        .locator('.app-name' + part)
        .evaluate((el) => getComputedStyle(el).color);
      await expect(page.locator('.editor-brand' + part)).toHaveCSS(
        'color',
        color,
      );
    }
  }
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(title).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.language-control')).toBeInViewport({
      ratio: 1,
    });
  }
  await page.addInitScript(() => {
    const match = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      match(query.includes('display-mode: standalone') ? 'all' : query);
  });
  await page.reload();
  await expect(title).toBeVisible();
  await expect(install).toHaveCount(0);
  const manifest = await (
    await page.request.get('/manifest.webmanifest')
  ).json();
  expect(manifest).toMatchObject({
    name: 'SQLDB Explorer',
    short_name: 'SQLDB',
  });
});
