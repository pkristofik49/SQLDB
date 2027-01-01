import { test, expect } from './fixtures';

test('query limits, visibility, ordering and manual loading', async ({
  page,
}) => {
  const url = '/api/settings';
  const read = async () => (await page.request.get(url)).json();
  const before = await read();
  const modal = page.locator('.app-settings');
  const button = (name) => modal.getByRole('button', { name, exact: true });
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .locator('.activity-bottom')
      .getByRole('button', {
        name: 'Nastavení',
        exact: true,
      })
      .click();
    await button('Dotazy').click();
    const fields = modal.getByRole('spinbutton');
    await fields.nth(0).fill('0');
    await expect(button('Uložit změny')).toBeDisabled();
    await fields.nth(0).fill('5000');
    await fields.nth(1).fill('0');
    await fields.nth(2).fill('77');
    const batch = modal.getByLabel('Velikost dávky DBMS_OUTPUT (řádky)');
    await batch.fill('0');
    await expect(button('Uložit změny')).toBeDisabled();
    await batch.fill('25');
    await modal.getByLabel('Maximální počet řádků DBMS_OUTPUT').fill('0');
    await modal.getByLabel('Maximální počet znaků DBMS_OUTPUT').fill('0');
    await button('DB Explorer').click();
    await modal.getByRole('switch', { name: /Načíst objekty/ }).uncheck();
    const rows = modal.locator('.type-settings > div');
    await expect(rows.first().getByRole('img')).toHaveCount(3);
    await rows.nth(1).dragTo(rows.first());
    await rows.nth(1).getByRole('checkbox').uncheck();
    expect(await read()).toEqual(before);
    await button('Uložit změny').click();
    await expect(modal).not.toBeVisible();
    const saved = await read();
    expect(saved).toMatchObject({
      systemBatchSize: 5000,
      systemTimeout: 0,
      userTimeout: 77,
      outputRows: 0,
      outputLength: 0,
      outputBatch: 25,
      autoLoadObjects: false,
    });
    expect(saved.explorerTypes.hidden).toEqual(['TABLE']);
    expect(saved.explorerTypes.order[0]).toBe('VIEW');
    const loads = [];
    page.on('request', (r) => {
      const { pathname, search } = new URL(r.url());
      if (pathname.endsWith('/objects')) loads.push(search);
    });
    await page.reload();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const groups = page.locator('.database-tree .object-group-heading');
    await expect(groups).toHaveCount(3);
    await expect(groups.first()).toHaveText('Pohledy');
    await expect(groups.locator('small')).toHaveCount(0);
    expect(loads).toHaveLength(0);
    await page
      .getByRole('button', {
        name: 'Obnovit Pohledy ve schématu main',
      })
      .click();
    await expect(groups.locator('small')).toHaveCount(1);
    expect(loads).toEqual(['?schema=main&type=VIEW']);
    const response = page.waitForResponse((r) => r.url().endsWith('/objects'));
    await page.getByRole('button', { name: 'Obnovit schéma main' }).click();
    const catalog = await (await response).json();
    expect(catalog.some((row) => row.type === 'TABLE')).toBe(false);
    await expect(groups.locator('small')).toHaveCount(3);
    const schema = page.locator('.database-tree .schema-row .schema-heading');
    await expect(schema).toHaveAccessibleName('main');
    const total = await schema.locator('small').boundingBox();
    const count = await groups.first().locator('small').boundingBox();
    expect(total.x + total.width).toBeCloseTo(count.x + count.width, 0);
    expect(loads).toEqual(['?schema=main&type=VIEW', '']);
  } finally {
    const {
      systemBatchSize,
      systemTimeout,
      userTimeout,
      autoLoadObjects,
      explorerTypes,
    } = before;
    await page.request.put(url, {
      data: {
        values: {
          systemBatchSize,
          systemTimeout,
          userTimeout,
          outputRows: before.outputRows,
          outputLength: before.outputLength,
          outputBatch: before.outputBatch,
          autoLoadObjects,
          explorerTypes,
        },
        collections: {},
      },
    });
  }
});
