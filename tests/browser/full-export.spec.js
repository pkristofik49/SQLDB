import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { test, expect } from './fixtures';

const sql =
  'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 ' +
  'FROM n WHERE i<12005) SELECT i AS id, CASE WHEN i>1000 THEN ' +
  "'outside' ELSE 'preview' END AS category FROM n ORDER BY i;";
async function open(page) {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const editor = page.getByRole('textbox', { name: 'SQL editor' });
  await editor.fill(sql);
  await editor.press('Control+Enter');
  await expect(page.locator('.result-info strong')).toHaveText('1\u00a0000');
  return editor;
}
async function download(page, format) {
  await page.locator('.export-format').selectOption(format);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportovat', exact: true }).click();
  return readFile(await (await pending).path());
}

test('all formats export beyond preview and API limits', async ({ page }) => {
  const editor = await open(page);
  // Export belongs to the executed result even after editing the SQL.
  await editor.fill('SELECT 999 AS changed_editor;');
  const requests = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/export'))
      requests.push(request.postDataJSON().sql);
  });
  for (const format of ['csv', 'json', 'xml', 'xlsx']) {
    const data = await download(page, format);
    if (format === 'csv') {
      const rows = data.toString('utf8').trim().split('\r\n');
      expect(rows).toHaveLength(12006);
      expect(rows.at(-1)).toBe('"12005";"outside"');
    } else if (format === 'json') {
      const result = JSON.parse(data.toString('utf8'));
      expect(result.rows).toHaveLength(12005);
      expect(result.rows.at(-1)).toEqual([12005, 'outside']);
    } else if (format === 'xml') {
      const result = await page.evaluate((text) => {
        const doc = new DOMParser().parseFromString(text, 'application/xml');
        const rows = doc.querySelectorAll('rows > row');
        return {
          count: rows.length,
          last: rows[rows.length - 1].querySelector('cell').textContent,
        };
      }, data.toString('utf8'));
      expect(result).toEqual({ count: 12005, last: '12005' });
    } else {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(data);
      const sheet = book.worksheets[0];
      expect(sheet.rowCount).toBe(12006);
      expect(sheet.getCell('A12006').value).toBe(12005);
    }
    await expect(page.locator('.result-info strong')).toHaveText('1\u00a0000');
  }
  expect(requests).toEqual([sql, sql, sql, sql]);
  await expect(editor).toHaveValue('SELECT 999 AS changed_editor;');
});

test('export filters and sorts rows beyond the preview', async ({ page }) => {
  await open(page);
  await page
    .getByRole('textbox', { name: 'Filtrovat výsledky', exact: true })
    .fill('outside');
  const sort = page
    .getByRole('columnheader', { name: /id/ })
    .getByRole('button');
  await sort.click();
  await sort.click();
  const result = JSON.parse((await download(page, 'json')).toString('utf8'));
  expect(result.rows).toHaveLength(11005);
  expect(result.rows[0]).toEqual([12005, 'outside']);
  expect(result.rows.at(-1)).toEqual([1001, 'outside']);
});

test('failed full export does not silently download the preview', async ({
  page,
}) => {
  await open(page);
  const downloads = [];
  page.on('download', (file) => downloads.push(file));
  await page.route('**/api/sessions/*/export', (route) =>
    route.fulfill({
      status: 400,
      json: { error: 'Export query failed' },
    }),
  );
  await page.getByRole('button', { name: 'Exportovat', exact: true }).click();
  await expect(page.locator('.export-error')).toContainText(
    'Export query failed',
  );
  expect(downloads).toHaveLength(0);
  await expect(page.locator('.result-info strong')).toHaveText('1\u00a0000');
});
