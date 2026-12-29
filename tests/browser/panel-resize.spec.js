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
  await touchDrag(page, widthHandle, 35, 0);
  await expect
    .poll(async () => (await size(sidebar)).width)
    .toBeCloseTo(before + 35, 0);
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
