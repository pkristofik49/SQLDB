import { test, expect } from './fixtures';

test(
  'table and view structure show complete data ' +
    'types and safe multiline comments in both ' +
    'languages',
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const profile = {
      id: 'structure-oracle',
      name: 'Oracle structure',
      type: 'oracle',
      host: 'test',
      username: 'reader',
      hasSavedPassword: true,
    };
    const catalog = [
      { schema: 'APP', name: 'T_STRUCTURE', type: 'TABLE' },
      { schema: 'APP', name: 'V_STRUCTURE', type: 'VIEW' },
    ];
    const comment =
      'Business description\n<script>window.structureInjected=true</script>';
    await page.route('**/api/connections', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ json: [...(await response.json()), profile] });
    });
    await page.route('**/api/connections/structure-oracle/connect', (route) =>
      route.fulfill({ json: { sessionId: 'structure-session', profile } }),
    );
    await page.route('**/api/sessions/structure-session/objects', (route) =>
      route.fulfill({ json: catalog }),
    );
    await page.route('**/api/sessions/structure-session/details', (route) =>
      route.fulfill({
        json: {
          columns: [
            {
              name: 'ID',
              position: 1,
              type: 'NUMBER(12,2)',
              nullable: false,
              primaryKey: true,
              defaultValue: '0',
              comment: 'Identifier',
            },
            {
              name: 'NAME',
              position: 3,
              type: 'VARCHAR2(100 CHAR)',
              nullable: true,
              defaultValue: null,
              comment,
            },
            {
              name: 'CODE',
              position: 14,
              type: 'VARCHAR2(100 BYTE)',
              nullable: true,
              comment: null,
            },
          ],
          comment:
            route.request().postDataJSON().type === 'VIEW'
              ? 'Description of the view'
              : comment,
          definition: 'CREATE TABLE example(id NUMBER);',
          commentsSupported: true,
        },
      }),
    );
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('button', { name: /Oracle structure Oracle/ })
      .dblclick();
    await page.getByRole('button', { name: 'Tabulky 1', exact: true }).click();
    await page
      .getByRole('button', { name: 'T_STRUCTURE', exact: true })
      .dblclick();
    await expect(page.locator('.object-comment p')).toHaveText(comment);
    await expect(page.locator('td.structure-position')).toHaveText([
      '1',
      '3',
      '14',
    ]);
    await expect(
      page.getByRole('columnheader', { name: 'Komentář sloupce', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.structure-table .type-value')).toHaveText([
      'NUMBER(12,2)',
      'VARCHAR2(100 CHAR)',
      'VARCHAR2(100 BYTE)',
    ]);
    await expect(page.locator('.structure-table .column-comment')).toHaveText([
      'Identifier',
      comment,
      '—',
    ]);
    await expect(page.locator('.object-structure script')).toHaveCount(0);
    expect(await page.evaluate(() => window.structureInjected)).toBeUndefined();
    const sortedRequests = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/structure-session/details'))
        sortedRequests.push(request.url());
    });
    async function sortBy(name, order, direction) {
      const header = page.getByRole('columnheader', { name, exact: true });
      await header.getByRole('button').click();
      await expect(header).toHaveAttribute('aria-sort', direction);
      await expect(page.locator('td.structure-position')).toHaveText(order);
    }
    await sortBy('Pořadí', ['14', '3', '1'], 'descending');
    await sortBy('Pořadí', ['1', '3', '14'], 'ascending');
    await sortBy('Sloupec', ['14', '1', '3'], 'ascending');
    await sortBy('Sloupec', ['3', '1', '14'], 'descending');
    await sortBy('Klíč', ['3', '14', '1'], 'ascending');
    await sortBy('Klíč', ['1', '3', '14'], 'descending');
    await sortBy('Komentář sloupce', ['3', '1', '14'], 'ascending');
    await sortBy('Komentář sloupce', ['1', '3', '14'], 'descending');
    expect(sortedRequests).toEqual([]);
    await page.getByRole('button', { name: 'Pohledy 1', exact: true }).click();
    await page
      .getByRole('button', { name: 'V_STRUCTURE', exact: true })
      .dblclick();
    await expect(page.locator('.object-comment p')).toHaveText(
      'Description of the view',
    );
    await expect(page.locator('td.structure-position')).toHaveText([
      '1',
      '3',
      '14',
    ]);
    await page
      .getByRole('combobox', { name: 'Jazyk', exact: true })
      .selectOption('en');
    await expect(
      page.getByRole('columnheader', { name: 'Column comment', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Table / view comment', exact: true }),
    ).toBeVisible();
    await page.locator('.theme-picker select').selectOption('light');
    await page.screenshot({
      path: 'test-results/structure-comments-desktop.png',
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole('button', { name: 'Hide sidebar', exact: true })
      .click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page.locator('.object-comment p')).toBeVisible();
    await page.screenshot({
      path: 'test-results/structure-comments-mobile.png',
      fullPage: true,
    });
  },
);
