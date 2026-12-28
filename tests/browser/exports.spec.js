import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { test, expect } from './fixtures';

test(
  'JSON, XML and XLSX export every filtered row in ' +
    'the selected order across ' +
    'pages',
  async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .getByRole('textbox', { name: 'SQL editor', exact: true })
      .fill(
        [
          'WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n+1 ' +
            'FROM numbers WHERE n<105)',
          "SELECT n AS id, 'Item ' || n AS name, CASE WHEN n%2=0 THEN " +
            "'even' ELSE 'odd' END AS category,",
          "CASE WHEN n%5=0 THEN NULL ELSE 'Žluť & <data>' END AS note " +
            'FROM numbers ORDER BY n;',
        ].join('\n'),
      );
    await page
      .getByRole('textbox', { name: 'SQL editor', exact: true })
      .press('Control+Enter');
    await expect(page.locator('.result-info strong')).toHaveText('105');
    await page
      .getByRole('textbox', { name: 'Filtrovat výsledky', exact: true })
      .fill('even');
    const sort = page
      .getByRole('columnheader', { name: /id/ })
      .getByRole('button');
    await sort.click();
    await sort.click();
    await expect(
      page.locator('.result-table tbody tr').first().locator('td').nth(1),
    ).toHaveText('104');
    await expect(page.locator('.result-table tbody tr')).toHaveCount(50);
    for (const format of ['json', 'xml', 'xlsx']) {
      await page
        .getByRole('combobox', { name: 'Formát exportu', exact: true })
        .selectOption(format);
      const downloaded = page.waitForEvent('download');
      await page
        .getByRole('button', { name: 'Exportovat', exact: true })
        .click();
      const download = await downloaded;
      expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${format}$`));
      const data = await readFile(await download.path());
      if (format === 'json') {
        const result = JSON.parse(data.toString('utf8'));
        expect(result.columns.map((c) => c.name)).toEqual([
          'id',
          'name',
          'category',
          'note',
        ]);
        expect(result.rows).toHaveLength(52);
        expect(result.rows[0]).toEqual([
          104,
          'Item 104',
          'even',
          'Žluť & <data>',
        ]);
        expect(result.rows.at(-1)[0]).toBe(2);
        expect(result.rows.some((row) => row[3] === null)).toBe(true);
      } else if (format === 'xml') {
        const result = await page.evaluate((text) => {
          const doc = new DOMParser().parseFromString(text, 'application/xml');
          return {
            valid: !doc.querySelector('parsererror'),
            rows: doc.querySelectorAll('rows > row').length,
            first: doc.querySelector('row cell[column="1"]').textContent,
            note: doc.querySelector('row cell[column="4"]').textContent,
          };
        }, data.toString('utf8'));
        expect(result).toEqual({
          valid: true,
          rows: 52,
          first: '104',
          note: 'Žluť & <data>',
        });
      } else {
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(data);
        const sheet = book.getWorksheet('Výsledky');
        expect(sheet.rowCount).toBe(53);
        expect(sheet.getCell('A2').value).toBe(104);
        expect(sheet.getCell('A53').value).toBe(2);
        expect(sheet.getCell('D2').value).toBe('Žluť & <data>');
        expect(sheet.getCell('A2').type).toBe(ExcelJS.ValueType.Number);
      }
    }
    expect(errors).toEqual([]);
  },
);

test('first Excel export works offline using the PWA-cached writer', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await page
    .getByRole('combobox', { name: 'Jazyk', exact: true })
    .selectOption('en');
  await context.setOffline(true);
  await page
    .getByRole('combobox', { name: 'Export format', exact: true })
    .selectOption('xlsx');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await downloaded,
    book = new ExcelJS.Workbook();
  await book.xlsx.load(await readFile(await download.path()));
  expect(book.getWorksheet('Results').rowCount).toBe(13);
  await context.setOffline(false);
});
