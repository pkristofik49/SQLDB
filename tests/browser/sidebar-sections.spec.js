import { test, expect } from './fixtures';

test.use({ appLocale: '' });

test('all four section headers align their rightmost icons', async ({
  page,
}) => {
  const headers = page.locator('.sidebar-section-heading');
  await page.goto('/');
  for (const sidebarWidth of [410, 264, 180]) {
    await page.evaluate((width) => {
      localStorage.setItem(
        'sqldb-layout',
        JSON.stringify({
          sidebarWidth: width,
          paneOrder: ['connections', 'explorer', 'projects', 'files'],
        }),
      );
    }, sidebarWidth);
    await page.reload();
    await expect(headers).toHaveCount(4);
    await expect(page.locator('.sidebar')).toHaveCSS(
      'width',
      sidebarWidth + 'px',
    );
    const positions = await headers.evaluateAll((elements) =>
      elements.map((header) => {
        const bounds = header.getBoundingClientRect();
        return ['.pane-maximize svg', '.pane-toggle svg'].map((selector) => {
          const icon = header.querySelector(selector).getBoundingClientRect();
          return Math.round(bounds.right - icon.x - icon.width / 2);
        });
      }),
    );
    for (const pair of positions) expect(pair).toEqual(positions[0]);
  }
});

test('long sidebar rows scroll inside each section', async ({ page }) => {
  await page.goto('/');
  await page.locator('.projects-pane .pane-toggle').click();
  await expect(page.locator('.moving-pane')).toHaveCount(0);
  for (const [area, row, label] of [
    ['connection-list', 'database-folder-heading', 'database-folder-toggle'],
    ['database-tree', 'object-item', 'object-name'],
    ['projects-content', 'project-row', 'project-name'],
  ]) {
    const list = page.locator('.' + area);
    await expect(list).toBeVisible();
    const scrolled = await list.evaluate(
      (el, [row, label]) => {
        const item = document.createElement('div');
        item.className = row;
        const button = document.createElement('button');
        button.className = label;
        button.textContent = 'LONG_NAME_'.repeat(30);
        item.append(button);
        for (let i = 0; i < 50; i++) el.append(item.cloneNode(true));
        el.scrollTo(120, 120);
        return el.scrollLeft > 0 && el.scrollTop > 0;
      },
      [row, label],
    );
    expect(scrolled, area).toBe(true);
  }
});

test('English is the default until the user chooses Czech', async ({
  page,
  context,
}) => {
  await page.goto('/');
  const language = '.language-control select';
  await expect(page.locator(language)).toHaveValue('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator(language).selectOption('cs');
  await page.reload();
  await expect(page.locator(language)).toHaveValue('cs');
  const next = await context.newPage();
  await next.goto('/');
  await expect(next.locator(language)).toHaveValue('cs');
  await next.close();
});

test('visible sections persist and maximize restores prior layout', async ({
  page,
}) => {
  await page.goto('/');
  const panes = page.locator('.sidebar-panes > section');
  const buttons = page.locator('.activity-main button[data-pane]');
  await expect(buttons).toHaveCount(5);
  const files = buttons.nth(3);
  await expect(files).toHaveAttribute('aria-pressed', 'false');
  await files.click();
  await expect(files).toHaveAttribute('aria-pressed', 'true');
  await expect(panes).toHaveCount(4);
  await page.reload();
  await expect(panes).toHaveCount(4);
  await panes.last().locator('.pane-toggle').click();
  await expect(panes.last()).toHaveClass(/collapsed/);
  await panes.last().locator('.pane-toggle').click();
  await expect(panes.last()).not.toHaveClass(/collapsed/);
  await expect(page.locator('.moving-pane')).toHaveCount(0);
  await panes.last().locator('.sidebar-section-heading').press('ArrowUp');
  await expect(panes.nth(2)).toHaveClass(/project-files/);
  await panes.nth(2).locator('.sidebar-section-heading').press('ArrowDown');
  const state = () =>
    panes.evaluateAll((els) =>
      els.map((el) => el.classList.contains('collapsed')),
    );
  const initial = await state();
  for (let i = 0; i < 4; i++) {
    const expand = panes.nth(i).locator('.pane-maximize');
    await expand.click();
    await expect(expand).toHaveAttribute('aria-pressed', 'true');
    expect(await state()).toEqual(initial.map((_, n) => n !== i));
    await expand.click();
    expect(await state()).toEqual(initial);
  }
  await files.click();
  await expect(panes).toHaveCount(3);
  await buttons.nth(1).click();
  await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await expect(panes).toHaveCount(2);
  await panes.first().locator('.sidebar-section-heading').press('ArrowDown');
  await expect(panes.first()).toHaveClass(/projects-pane/);
  await buttons.first().click();
  await buttons.nth(2).click();
  await expect(page.locator('.empty-panes')).toBeVisible();
  for (const button of await buttons.all()) await button.click();
  await expect(panes).toHaveCount(5);
  await expect(panes.nth(1)).toHaveClass(/explorer-pane/);
  await expect(panes.nth(2)).toHaveClass(/connections-pane/);
  await expect(panes.last()).toHaveClass(/location-files/);
});
