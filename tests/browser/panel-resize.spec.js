import { test, expect } from './fixtures';

test.use({ hasTouch: true });
async function size(locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Panel is not visible');
  return box;
}
async function drag(page, handle, dx, dy) {
  const box = await size(handle);
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await page.mouse.up();
}
async function touchDrag(page, handle, dx, dy) {
  const box = await size(handle);
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const client = await page.context().newCDPSession(page);
  try {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + dx, y: y + dy }],
    });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  } finally {
    await client.detach();
  }
}

test('panel sizes persist while editor and results stay usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const sidebar = page.locator('.sidebar');
  const editorPanel = page.locator('.editor-panel');
  const results = page.locator('.results-panel');
  const widthHandle = page.getByRole('separator', {
    name: 'Šířka panelu připojení',
    exact: true,
  });
  const heightHandle = page.getByRole('separator', {
    name: 'Poměr SQL editoru a výsledků',
    exact: true,
  });
  const initialWidth = (await size(sidebar)).width;
  const initialHeight = (await size(editorPanel)).height;
  const initialResults = (await size(results)).height;
  const sql = await page
    .getByRole('textbox', { name: 'SQL editor' })
    .inputValue();
  await drag(page, widthHandle, 100, 0);
  await expect
    .poll(async () => (await size(sidebar)).width)
    .toBeCloseTo(initialWidth + 100, 0);
  await drag(page, heightHandle, 0, 70);
  await expect
    .poll(async () => (await size(editorPanel)).height)
    .toBeCloseTo(initialHeight + 70, 0);
  expect((await size(results)).height).toBeCloseTo(initialResults - 70, 0);
  await expect(page.getByRole('textbox', { name: 'SQL editor' })).toHaveValue(
    sql,
  );
  await page.reload();
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await expect
    .poll(async () => (await size(sidebar)).width)
    .toBeCloseTo(initialWidth + 100, 0);
  await expect
    .poll(async () => (await size(editorPanel)).height)
    .toBeCloseTo(initialHeight + 70, 0);
  await widthHandle.focus();
  await widthHandle.press('End');
  const maximum = Number(await widthHandle.getAttribute('aria-valuemax'));
  await expect.poll(async () => (await size(sidebar)).width).toBe(maximum);
  await widthHandle.dblclick();
  await heightHandle.dblclick();
  await expect.poll(async () => (await size(sidebar)).width).toBe(initialWidth);
  await expect
    .poll(async () => (await size(editorPanel)).height)
    .toBeCloseTo(initialHeight, 0);
  const editor = page.getByRole('textbox', { name: 'SQL editor' });
  await editor.fill("SELECT 'resized' AS marker;");
  await editor.press('Control+Enter');
  await expect(
    page.getByRole('cell', { name: 'resized', exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: 'test-results/panel-resize.png',
    fullPage: true,
  });
});

test('touch and keyboard resizing fit a small viewport', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(
    page.getByRole('cell', { name: 'Anna Nováková', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Zobrazit postranní panel' }).click();
  const sidebar = page.locator('.sidebar');
  const widthHandle = page.getByRole('separator', {
    name: 'Šířka panelu připojení',
    exact: true,
  });
  const before = (await size(sidebar)).width;
  await expect.poll(async () => (await size(sidebar)).x).toBe(44);
  await touchDrag(page, widthHandle, 35, 0);
  await expect
    .poll(async () => (await size(sidebar)).width)
    .toBeCloseTo(before + 35, 0);
  const connectionsHandle = page.getByRole('separator', {
    name: 'Poměr připojení a DB exploreru',
    exact: true,
  });
  const connections = page.locator('.connections-pane');
  const connectionsBefore = (await size(connections)).height;
  await touchDrag(page, connectionsHandle, 0, 30);
  await expect
    .poll(async () => (await size(connections)).height)
    .toBeCloseTo(connectionsBefore + 30, 0);
  await page.getByRole('button', { name: 'Skrýt postranní panel' }).click();
  const heightHandle = page.getByRole('separator', {
    name: 'Poměr SQL editoru a výsledků',
    exact: true,
  });
  const height = (await size(page.locator('.editor-panel'))).height;
  await touchDrag(page, heightHandle, 0, 25);
  await expect
    .poll(async () => (await size(page.locator('.editor-panel'))).height)
    .toBeCloseTo(height + 25, 0);
  await heightHandle.focus();
  await heightHandle.press('ArrowUp');
  expect((await size(page.locator('.editor-panel'))).height).toBeLessThan(
    height + 25,
  );
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: innerWidth,
  }));
  expect(dimensions.width).toBeLessThanOrEqual(dimensions.viewport);
  const footer = await size(page.locator('.statusbar'));
  expect(footer.y + footer.height).toBeLessThanOrEqual(845);
  expect(errors).toEqual([]);
});

test('both dividers resize adjacent panes with projects in the middle', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const projects = page.locator('.projects-pane');
  const connections = page.locator('.connections-pane');
  const explorer = page.locator('.explorer-pane');
  const heights = async () =>
    Promise.all(
      [connections, projects, explorer].map(
        async (pane) => (await size(pane)).height,
      ),
    );
  const divider = (name) => page.getByRole('separator', { name, exact: true });
  const first = divider('Poměr připojení a projektů');
  const second = divider('Poměr projektů a DB exploreru');
  await projects.locator('.sidebar-section-heading').press('ArrowUp');
  await projects.getByRole('button', { name: 'Rozbalit projekty' }).click();
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect(page.locator('.sidebar-panes .moving-pane')).toHaveCount(0);
  const [c, p, e] = await heights();
  await drag(page, second, 0, 60);
  const [c1, p1, e1] = await heights();
  expect(c1).toBeCloseTo(c, 0);
  expect(p1).toBeCloseTo(p + 60, 0);
  expect(e1).toBeCloseTo(e - 60, 0);
  await touchDrag(page, first, 0, 35);
  const [c2, p2, e2] = await heights();
  expect(c2).toBeCloseTo(c + 35, 0);
  expect(p2).toBeCloseTo(p1 - 35, 0);
  expect(e2).toBeCloseTo(e1, 0);
  await page.reload();
  await expect(second).toBeVisible();
  await expect.poll(heights).toEqual([c2, p2, e2]);
  await second.press('ArrowUp');
  expect((await size(projects)).height).toBeCloseTo(p2 - 10, 0);
  await page.locator('.sidebar').screenshot({
    path: 'test-results/projects-middle.png',
  });
  await projects.getByRole('button', { name: 'Sbalit projekty' }).click();
  await expect(page.locator('.connections-splitter')).toHaveCount(1);
  await projects.getByRole('button', { name: 'Rozbalit projekty' }).click();
  await expect
    .poll(async () => (await size(projects)).height)
    .toBeCloseTo(p2 - 10, 0);
});

test('sidebar split persists and preserves navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const handle = page.getByRole('separator', {
    name: 'Poměr připojení a DB exploreru',
    exact: true,
  });
  const connections = page.locator('.connections-pane');
  const explorer = page.locator('.explorer-pane');
  const before = (await size(connections)).height;
  const explorerBefore = (await size(explorer)).height;
  await drag(page, handle, 0, 90);
  await expect
    .poll(async () => Math.abs((await size(connections)).height - before - 90))
    .toBeLessThanOrEqual(1);
  const resized = (await size(connections)).height;
  expect((await size(explorer)).height).toBeCloseTo(
    explorerBefore - (resized - before),
    0,
  );
  await page.reload();
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await expect.poll(async () => (await size(connections)).height).toBe(resized);
  await page.getByRole('button', { name: 'Skrýt postranní panel' }).click();
  await page.getByRole('button', { name: 'Zobrazit postranní panel' }).click();
  await expect.poll(async () => (await size(connections)).height).toBe(resized);
  await page.getByRole('button', { name: 'Správa připojení' }).click();
  await expect(handle).toHaveCount(0);
  await page.getByRole('button', { name: 'Databázový průzkumník' }).click();
  await expect.poll(async () => (await size(connections)).height).toBe(resized);
  await handle.focus();
  await handle.press('End');
  expect((await size(explorer)).height).toBeGreaterThanOrEqual(159);
  await expect(
    page.getByRole('textbox', { name: 'Hledat databázový objekt' }),
  ).toBeVisible();
  await handle.press('Home');
  expect((await size(connections)).height).toBeGreaterThanOrEqual(209);
  await expect(
    page.getByRole('button', { name: 'Nová databáze' }),
  ).toBeVisible();
  await handle.dblclick();
  await expect
    .poll(async () => (await size(connections)).height)
    .toBeCloseTo(before, 0);
  await page.screenshot({ path: 'test-results/sidebar-split.png' });
});

test('sidebar panes collapse independently without losing the split', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const connections = page.locator('.connections-pane');
  const explorer = page.locator('.explorer-pane');
  const handle = page.locator('.connections-splitter');
  const search = explorer.getByRole('textbox');
  const button = (name) => page.getByRole('button', { name, exact: true });
  await drag(page, handle, 0, 60);
  const first = await size(connections);
  const second = await size(explorer);
  await search.fill('customers');
  await button('Sbalit připojení').click();
  await expect(button('Rozbalit připojení')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(connections.locator('.connection-list')).toBeHidden();
  await expect(handle).toBeHidden();
  expect((await size(connections)).height).toBe(
    (await size(connections.locator('.sidebar-section-heading'))).height,
  );
  expect((await size(explorer)).height).toBeGreaterThan(second.height);
  await button('Sbalit průzkumník databáze').press('Enter');
  await expect(search).toBeHidden();
  await expect(button('Rozbalit průzkumník databáze')).toBeVisible();
  expect((await size(explorer)).height).toBeLessThan(45);
  await button('Rozbalit připojení').click();
  await expect
    .poll(async () => (await size(connections)).height)
    .toBeGreaterThan(first.height);
  await button('Rozbalit průzkumník databáze').click();
  await expect(search).toHaveValue('customers');
  await expect(handle).toBeVisible();
  await expect
    .poll(async () => (await size(connections)).height)
    .toBe(first.height);
  await expect
    .poll(async () => (await size(explorer)).height)
    .toBe(second.height);
  await button('Sbalit připojení').click();
  await page.reload();
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await expect(button('Rozbalit připojení')).toBeVisible();
  await button('Správa připojení').click();
  await expect(button('Nová databáze')).toBeVisible();
  await button('Databázový průzkumník').click();
  await page.screenshot({ path: 'test-results/collapsed-connections.png' });
  await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Collapse database explorer').tap();
  await button('Expand connections').tap();
  await page.screenshot({ path: 'test-results/collapsed-explorer.png' });
  await button('Expand database explorer').tap();
  await expect(handle).toBeVisible();
});

test('empty projects pane below explorer remembers its state', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const pane = page.locator('.projects-pane');
  const content = pane.locator('.projects-content');
  const explorer = page.locator('.explorer-pane');
  const button = (name) => pane.getByRole('button', { name });
  await expect(pane).toHaveAccessibleName('PROJEKTY');
  await expect(content).toBeHidden();
  const before = await size(explorer);
  expect((await size(pane)).y).toBeCloseTo(before.y + before.height, 0);
  await button('Rozbalit projekty').click();
  await expect(content).toBeVisible();
  await expect(content).toBeEmpty();
  await page.reload();
  await expect(button('Sbalit projekty')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(pane).toHaveAccessibleName('PROJECTS');
  await expect(pane).toBeInViewport({ ratio: 1 });
  await button('Collapse projects').tap();
  await expect(content).toBeHidden();
});

test('dragging sidebar headings reorders the panes and keeps state', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const heading = (name) =>
    page.locator(`.${name}-pane .sidebar-section-heading`);
  const projects = heading('projects');
  const connections = heading('connections');
  const explorer = heading('explorer');
  const order = () =>
    page
      .locator('.sidebar-panes > section')
      .evaluateAll((els) => els.map((el) => el.classList[0].split('-')[0]));
  const search = page.locator('.explorer-search input').first();
  await search.fill('customers');
  await projects.dragTo(connections);
  expect(await order()).toEqual(['projects', 'connections', 'explorer']);
  await expect(search).toHaveValue('customers');
  await expect(page.locator('.projects-content')).toBeHidden();
  await page.reload();
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  expect(await order()).toEqual(['projects', 'connections', 'explorer']);
  await page.screenshot({ path: 'test-results/projects-first.png' });
  await projects.hover();
  await page.mouse.down();
  const middle = await size(connections);
  const sidebar = page.locator('.sidebar-panes');
  await sidebar.evaluate((el) => {
    el.addEventListener(
      'pointermove',
      () => {
        requestAnimationFrame(() => {
          const moving = [...el.querySelectorAll(':scope > section')].filter(
            (pane) =>
              pane
                .getAnimations()
                .some((motion) =>
                  motion.effect.getKeyframes().some((frame) => frame.transform),
                ),
          );
          el.dataset.animated = String(moving.length);
        });
      },
      { once: true },
    );
  });
  await page.mouse.move(middle.x + 30, middle.y + 12);
  await expect(sidebar).toHaveAttribute('data-animated', '2');
  expect(await order()).toEqual(['connections', 'projects', 'explorer']);
  await expect(page.locator('.pane-preview')).toHaveText('PROJEKTY');
  await expect(page.locator('.pane-drop-line')).toBeVisible();
  await page.locator('.sidebar').screenshot({
    path: 'test-results/pane-preview.png',
  });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.pane-preview')).toBeHidden();
  expect(await order()).toEqual(['projects', 'connections', 'explorer']);
  await connections.dragTo(explorer);
  expect(await order()).toEqual(['projects', 'explorer', 'connections']);
  const handle = page.locator('.connections-splitter');
  const before = await size(handle);
  await drag(page, handle, 0, 40);
  expect((await size(handle)).y).toBeCloseTo(before.y + 40, 0);
  await projects.press('ArrowDown');
  expect(await order()).toEqual(['explorer', 'projects', 'connections']);
  await expect(projects).toBeFocused();
  await projects.press('ArrowDown');
  expect(await order()).toEqual(['explorer', 'connections', 'projects']);
  await projects.evaluate(async (el) => {
    await Promise.all(el.parentElement.getAnimations().map((a) => a.finished));
  });
  const start = await size(projects);
  const target = await size(explorer);
  await touchDrag(page, projects, 0, target.y - start.y);
  expect(await order()).toEqual(['projects', 'explorer', 'connections']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await projects.press('ArrowDown');
  expect(await order()).toEqual(['explorer', 'projects', 'connections']);
  expect(
    await projects.evaluate((el) => el.parentElement.getAnimations().length),
  ).toBe(0);
  await projects.press('ArrowUp');
  await page.getByRole('button', { name: 'Správa připojení' }).click();
  expect(await order()).toEqual(['connections']);
  await page.getByRole('button', { name: 'Databázový průzkumník' }).click();
  expect(await order()).toEqual(['projects', 'explorer', 'connections']);
});
