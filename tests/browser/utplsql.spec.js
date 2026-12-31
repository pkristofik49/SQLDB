import { test, expect } from './fixtures';

const junit = `<?xml version="1.0"?>
<testsuites time="0.5">
<testsuite name="T">
<testcase name="OK" classname="calc" time="0.2" assertions="2"/>
<testcase name="FAIL" classname="calc" time="0.3">
<failure><![CDATA[Expected <5>, received 4]]></failure>
<system-out>debug</system-out>
</testcase>
<testcase name="BROKEN" classname="calc"><error>ORA-01403</error></testcase>
<testcase name="OFF" classname="calc"><skipped/></testcase>
</testsuite>
</testsuites>`;
const coverage = `<coverage version="1">
<file path="package body qa.calc">
<lineToCover lineNumber="2" covered="true"/>
<lineToCover lineNumber="3" covered="false"/>
</file>
<file path="function qa.other">
<lineToCover lineNumber="1" covered="true"/>
</file>
</coverage>`;

async function open(page, readOnly = false) {
  const calls = [];
  const profile = {
    id: 'ut-ora',
    name: 'Reports',
    username: 'DEV',
    type: 'oracle',
    host: 'db.test',
    port: 1521,
    database: 'ORCL',
    readOnly,
    hasSavedPassword: true,
  };
  await page.route('**/api/connections', async (route) => {
    const data = await (await route.fetch()).json();
    await route.fulfill({ json: [...data, profile] });
  });
  await page.route('**/connections/ut-ora/connect', async (route) => {
    const session = await page.request.post(
      '/api/connections/demo-sqlite/connect',
      { data: {} },
    );
    const { sessionId } = await session.json();
    const base = '**/sessions/' + sessionId;
    await page.route(base + '/schemas*', (r) =>
      r.fulfill({ json: ['DEV', 'QA', 'EMPTY'] }),
    );
    await page.route(base + '/objects*', (r) =>
      r.fulfill({
        json: [{ schema: 'DEV', name: 'TEST_CALC', type: 'PACKAGE' }],
      }),
    );
    await page.route(base + '/utplsql', async (r) => {
      const body = r.request().postDataJSON();
      calls.push(body);
      if (body.action === 'list') {
        if (body.schema === 'DEV' && readOnly)
          return r.fulfill({
            status: 400,
            json: { error: 'ORA-00904: UT_RUNNER' },
          });
        return r.fulfill({
          json:
            body.schema === 'EMPTY'
              ? []
              : [
                  { suite: 'TEST_CALC', test_name: 'SUM_TEST', disabled: 0 },
                  { suite: 'TEST_CALC', test_name: 'OFF', disabled: 1 },
                ],
        });
      }
      if (body.action === 'source')
        return r.fulfill({
          json:
            body.name === 'OTHER'
              ? []
              : [
                  { line: 1, text: 'PACKAGE BODY calc AS' },
                  { line: 2, text: 'x := 1;' },
                  { line: 3, text: 'y := 2;' },
                ],
        });
      if (body.action === 'run') {
        await new Promise((resolve) => setTimeout(resolve, 350));
        return r.fulfill({
          json: { junit, coverage: body.coverage ? coverage : null },
        });
      }
      return r.abort();
    });
    await route.fulfill({ json: { profile, sessionId } });
  });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await expect(page.locator('.tests-open')).toHaveCount(0);
  await page
    .locator('.connection-select')
    .filter({ hasText: 'Reports' })
    .dblclick();
  await page.locator('.tests-open').click();
  const panel = page.locator('.ut-panel');
  await expect(panel.locator('select')).toHaveValue('DEV');
  return { calls, panel, run: panel.locator('.primary') };
}

test('utPLSQL discovery, scope, JUnit, coverage and source', async ({
  page,
}) => {
  const { calls, panel, run } = await open(page);
  await panel.locator('select').selectOption('QA');
  await expect(panel.locator('.ut-leaf').last()).toBeDisabled();
  await panel.getByText('SUM_TEST').click();
  await panel.getByLabel('Pokrytí kódu').check();
  await run.click();
  await page.locator('.query-tab').first().getByRole('tab').click();
  await page.getByRole('tab', { name: 'utPLSQL' }).click();
  await expect(panel.locator('.ut-detail')).toContainText('Expected <5>');
  expect(calls.at(-1)).toEqual({
    action: 'run',
    schema: 'QA',
    suite: 'TEST_CALC',
    test: 'SUM_TEST',
    coverage: true,
    coverageSchema: 'QA',
  });
  await expect(panel.locator('tbody tr')).toHaveCount(4);
  await panel.locator('.ut-counts .ut-error').click();
  await expect(panel.locator('tbody tr')).toHaveCount(1);
  await expect(panel.locator('.ut-detail')).toContainText('ORA-01403');
  const xml = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Stáhnout report XML' }).click();
  expect((await xml).suggestedFilename()).toBe(
    'QA.TEST_CALC.SUM_TEST-junit.xml',
  );
  await panel.getByRole('button', { name: /Pokrytí kódu.*66.7%/ }).click();
  await panel.getByText('package body qa.calc').click();
  await expect(panel.locator('.ut-code .hit')).toContainText('x := 1');
  expect(calls.at(-1)).toEqual({
    action: 'source',
    schema: 'QA',
    type: 'PACKAGE BODY',
    name: 'CALC',
  });
  await panel.getByLabel(/Nepokryté/).check();
  await expect(panel.locator('.ut-code div')).toHaveCount(1);
  await expect(panel.locator('.ut-code .miss')).toContainText('y := 2');
  await panel.getByRole('button', { name: 'Objekty' }).click();
  await panel.getByText('function qa.other').click();
  await expect(panel.getByText(/Zdrojový kód není dostupný/)).toBeVisible();
  await panel.locator('summary button').click();
  await panel.getByLabel('Pokrytí kódu').uncheck();
  await run.click();
  await expect(panel.locator('tbody tr')).toHaveCount(4);
  expect(calls.at(-1)).toEqual({
    action: 'run',
    schema: 'QA',
    suite: 'TEST_CALC',
    coverage: false,
  });
  await panel.getByText(/Celé schéma/).click();
  await run.click();
  await expect(panel.locator('tbody tr')).toHaveCount(4);
  expect(calls.at(-1)).toEqual({
    action: 'run',
    schema: 'QA',
    coverage: false,
  });
  await panel.locator('select').selectOption('EMPTY');
  await expect(panel.locator('.ut-report')).toHaveCount(0);
  await expect(run).toBeDisabled();
});

test('test owner and measured schema may differ', async ({ page }) => {
  const { calls, panel, run } = await open(page);
  await panel.getByLabel('Pokrytí kódu').check();
  await panel.getByLabel('Schéma kódu').selectOption('QA');
  await run.click();
  await panel.getByRole('button', { name: /Pokrytí kódu.*66.7%/ }).click();
  expect(calls.at(-1)).toEqual({
    action: 'run',
    schema: 'DEV',
    coverage: true,
    coverageSchema: 'QA',
  });
  await panel.getByLabel('Schéma kódu').selectOption('DEV');
  await panel.getByText('package body qa.calc').click();
  await expect(panel.locator('.ut-code .hit')).toContainText('x := 1');
  expect(calls.at(-1).schema).toBe('QA');
});

test('utPLSQL unavailable and read-only profiles', async ({ page }) => {
  const { calls, panel, run } = await open(page, true);
  await expect(panel.getByRole('alert')).toContainText('ORA-00904');
  await panel.locator('select').selectOption('QA');
  await expect(panel.getByText('SUM_TEST')).toBeVisible();
  await expect(run).toBeDisabled();
  expect(calls.every((r) => r.action === 'list')).toBeTruthy();
});
