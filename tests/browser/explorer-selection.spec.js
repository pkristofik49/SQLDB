import { test, expect } from './fixtures';

test('select and copy objects in tree order without opening details', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const tree = page.locator('.database-tree');
  const selected = tree.locator('.object-item.selected .object-name');
  const item = (name) => tree.getByRole('button', { name, exact: true });
  const copy = async (names) => {
    await page.keyboard.press('Control+c');
    await expect
      .poll(async () => {
        const text = await page.evaluate(() => navigator.clipboard.readText());
        return text.replaceAll('\r\n', '\n');
      })
      .toBe(names.join('\n'));
  };
  await item('products').click();
  await expect(selected).toHaveText(['products']);
  await item('customers').click({ modifiers: ['Control'] });
  await expect(selected).toHaveText(['customers', 'products']);
  await copy(['customers', 'products']);
  await item('products').click({ modifiers: ['Control'] });
  await expect(selected).toHaveText(['customers']);
  await item('products').click();
  await item('order_items').click({ modifiers: ['Shift'] });
  await expect(selected).toHaveText(['order_items', 'orders', 'products']);
  await item('customer_orders').click({ modifiers: ['Control', 'Shift'] });
  await copy(['order_items', 'orders', 'products', 'customer_orders']);
  await expect(page.locator('.object-panel')).toHaveCount(0);
  const search = page.locator('.explorer-search input');
  await search.fill('orders');
  await item('orders').focus();
  await copy(['orders', 'customer_orders']);
  await search.clear();
  await item('orders').focus();
  await page.keyboard.press('Escape');
  await expect(selected).toHaveCount(0);
  await item('orders').click();
  await copy(['orders']);
  const editor = page.locator('.code-input');
  await editor.fill('SELECT 123');
  await editor.press('Control+a');
  await copy(['SELECT 123']);
});
