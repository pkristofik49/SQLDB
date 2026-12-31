import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from './fixtures';

test('compare schemas and individual objects across SQLite files', async ({
  page,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'sqldb-compare-'));
  const filename = join(dir, 'source.sqlite');
  const db = new DatabaseSync(filename);
  db.exec(
    'CREATE TABLE customers (id INTEGER, specialty TEXT);' +
      'CREATE TABLE source_only (id INTEGER);',
  );
  db.close();
  const response = await page.request.post('/api/connections', {
    data: { name: 'CompareTest', type: 'sqlite', filename, readOnly: true },
  });
  const profile = await response.json();
  try {
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await page
      .locator('.connection-select')
      .filter({ hasText: 'CompareTest' })
      .dblclick();
    await expect(page.locator('.worksheet-binding')).toContainText(
      'CompareTest',
    );
    await page.locator('.compare-open').click();
    const pane = page.locator('.comparison');
    const run = pane.getByRole('button', { name: 'Porovnat', exact: true });
    await expect(run).toBeEnabled();
    await run.click();
    await expect(pane.locator('tr.different')).toContainText('customers');
    await expect(pane.locator('tr.missingTarget')).toContainText('source_only');
    await expect(pane.locator('tr.missingSource').first()).toBeVisible();
    await pane.locator('tr.different').click();
    const modal = page.getByRole('dialog');
    await expect(modal.locator('.source')).toContainText('specialty');
    await expect(modal.locator('.target')).toContainText('email');
    await expect(modal.locator('.migrate-target pre')).toContainText(
      'ADD COLUMN "specialty" TEXT;',
    );
    await expect(modal.locator('.migrate-source pre')).toContainText(
      'DROP COLUMN "specialty";',
    );
    await page.keyboard.press('Escape');
    await pane.locator('tr.missingTarget').click();
    await expect(modal.locator('.source')).toContainText('source_only');
    await expect(modal.locator('.target')).toContainText('není dostupný');
    await expect(modal.locator('.migrate-target pre')).toContainText(
      'CREATE TABLE "main"."source_only"',
    );
    await expect(modal.locator('.migrate-source pre')).toContainText(
      'DROP TABLE "main"."source_only";',
    );
    await page.keyboard.press('Escape');
    await pane.getByText('Změnit nastavení').click();
    await pane.getByText('Porovnat objekty').click();
    await pane.getByLabel('Struktura sloupců').check();
    await pane.locator('.source input').fill('source_only');
    await pane.locator('.target input').fill('products');
    await run.click();
    await pane.locator('tr.different').click();
    await expect(modal.locator('.source')).toContainText('source_only');
    await expect(modal.locator('.target')).toContainText('products');
    await expect(modal.locator('.target .changed').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('.query-tab').first().getByRole('tab').click();
    await page.getByRole('tab', { name: 'Porovnání' }).click();
    await expect(pane.locator('tr.different')).toBeVisible();
  } finally {
    await page.request.delete('/api/connections/' + profile.id, { data: {} });
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

async function mockOracle(page, onCompare = () => {}, account = {}, extra) {
  const primary = {
    id: 'compare-ora',
    name: 'Reports',
    username: 'DEV',
    type: 'oracle',
    host: 'db.test',
    port: 1521,
    database: 'ORCL',
    readOnly: true,
    hasSavedPassword: true,
    ...account,
  };
  const profiles = [primary];
  if (extra) profiles.push({ ...primary, ...extra, id: 'compare-extra' });
  await page.route('**/api/connections', async (route) => {
    const data = await (await route.fetch()).json();
    await route.fulfill({ json: [...data, ...profiles] });
  });
  await page.route('**/connections/compare-*/connect', async (route) => {
    const id = route.request().url().split('/').at(-2);
    const profile = profiles.find((p) => p.id === id);
    const session = await page.request.post(
      '/api/connections/demo-sqlite/connect',
      { data: {} },
    );
    const { sessionId } = await session.json();
    const base = '**/sessions/' + sessionId;
    await page.route(base + '/schemas*', (r) =>
      r.fulfill({ json: ['DEV', 'PROD'] }),
    );
    await page.route(base + '/objects*', (r) => {
      const schema =
        new URL(r.request().url()).searchParams.get('schema') || 'DEV';
      const names = [
        'INVOICES',
        'ARCHIVE',
        'PAYMENTS',
        'TMP_LOG',
        schema === 'DEV' ? 'NEW_SALES' : 'OLD_SALES',
      ];
      return r.fulfill({
        json: [
          ...names.map((name) => ({
            schema,
            name,
            type: 'TABLE',
          })),
          { schema, name: 'ISA_PK_COMMON', type: 'PACKAGE' },
          { schema, name: 'PK_CHANGED', type: 'PACKAGE' },
          { schema, name: 'PK_CHANGED', type: 'PACKAGE BODY' },
          { schema, name: 'ISA_PK_COMMON', type: 'PACKAGE BODY' },
          { schema, name: 'SEQ_COUNTER', type: 'SEQUENCE' },
          { schema, name: 'SEQ_MIN', type: 'SEQUENCE' },
          { schema, name: 'SEQ_CACHE', type: 'SEQUENCE' },
          { schema, name: 'IX_ID', type: 'INDEX' },
          {
            schema,
            type: 'INDEX',
            name: schema === 'DEV' ? 'SYS_C00127946' : 'SYS_C00801626',
          },
        ],
      });
    });
    await page.route(base + '/compare', async (r) => {
      const override = await onCompare(r.request().postDataJSON());
      if (Array.isArray(override)) return r.fulfill({ json: override });
      const { schema, names, mode } = r.request().postDataJSON();
      if (mode === 'systemIndexKeys') {
        return r.fulfill({
          json: [
            {
              owner: schema,
              name: schema === 'DEV' ? 'SYS_C00127946' : 'SYS_C00801626',
              table: 'INVOICES',
              kind: 'NORMAL',
              partitioned: 'NO',
              unique: 'UNIQUE',
              visibility: 'VISIBLE',
              columns: [['ID', null, 'ASC']],
            },
          ],
        });
      }
      const json = names.map((name) => {
        if (name.startsWith('SYS_C') || name === 'IX_ID')
          return {
            definition:
              'CREATE UNIQUE INDEX "' +
              schema +
              '"."' +
              name +
              '" ON "' +
              schema +
              '"."INVOICES" ("ID");',
          };
        if (name.startsWith('SEQ_')) {
          const differs = (field) => schema === 'DEV' && name === field;
          return {
            definition: [
              'CREATE SEQUENCE "' + schema + '"."' + name + '"',
              'MINVALUE ' + (differs('SEQ_MIN') ? 5 : 1),
              'START WITH ' + (differs('SEQ_COUNTER') ? 200 : 100),
              'CACHE ' + (differs('SEQ_CACHE') ? 50 : 20),
            ].join(' '),
          };
        }
        if (name === 'PK_CHANGED') {
          const target = schema === 'PROD';
          const pkg = target ? '"PK_CHANGED"' : 'pk_changed';
          const literal = target ? 'ABC' : 'abc';
          return {
            definition: `PACKAGE ${pkg}
AS
  msg CONSTANT VARCHAR2(10) := '${literal}';
END;`,
          };
        }
        if (name === 'ISA_PK_COMMON')
          return {
            definition:
              schema === 'DEV'
                ? 'PACKAGE isa_pk_common\nAS\n  PROCEDURE p; END;'
                : 'PACKAGE "ISA_PK_COMMON"\nAS\n  PROCEDURE p; END;',
          };
        if (name === 'ARCHIVE' && schema === 'DEV')
          return { error: 'ORA-01031' };
        const changed = schema === 'DEV' && name === 'INVOICES';
        const constraints = [
          '  PRIMARY KEY ("ID")\n  USING INDEX ENABLE',
          '  CHECK ("CUSTOMER_ID" IS NOT NULL) ENABLE',
        ];
        if (schema === 'PROD') constraints.reverse();
        return {
          definition: [
            'CREATE TABLE "' + schema + '"."' + name + '" (',
            '  ID NUMBER,',
            '  CUSTOMER_ID NUMBER,',
            changed ? '  TOTAL NUMBER(12,2),' : '  TOTAL NUMBER(8,2),',
            ...(changed ? ['  TAX NUMBER(8,2),'] : []),
            '  DATA CLOB, RESPONSE_DATA CLOB,',
            "  NOTE VARCHAR2(300) DEFAULT '" +
              'a'.repeat(changed ? 250 : 100) +
              "',",
            '  CREATED_AT DATE DEFAULT SYSDATE,',
            constraints.join(',\n'),
            schema === 'PROD'
              ? ')  NO INMEMORY ;'
              : ')\nLOB ("DATA") STORE AS SECUREFILE "SYS_LOB1$$"(NOCACHE)' +
                '\nLOB ("RESPONSE_DATA") STORE AS SECUREFILE (LOGGING) ;',
          ].join('\n'),
        };
      });
      return r.fulfill({ json });
    });
    await route.fulfill({ json: { sessionId, profile } });
  });
}

async function openOracleComparison(page) {
  await page
    .locator('.connection-select')
    .filter({ hasText: 'Reports' })
    .dblclick();
  await expect(page.locator('.worksheet-binding')).toContainText('Reports');
  await page.locator('.compare-open').click();
}

async function chooseProd(pane) {
  const target = pane.locator('.target select').last();
  await target.click();
  await target.selectOption('PROD');
}

test('compare two accounts without listing schemas', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => {
    if (request.url().includes('/schemas')) requests.push(request.url());
  });
  await mockOracle(
    page,
    undefined,
    { username: 'gcen_own' },
    { name: 'Gateway', username: 'xxx', proxySchema: 'itfs4_own' },
  );
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page
    .locator('.connection-select')
    .filter({ hasText: 'Gateway' })
    .dblclick();
  await expect(page.locator('.worksheet-binding')).toContainText('Gateway');
  await openOracleComparison(page);
  const pane = page.locator('.comparison');
  const source = pane.locator('.source select').last();
  const target = pane.locator('.target select').last();
  await expect(source).toHaveValue('GCEN_OWN');
  await expect(target).toHaveValue('ITFS4_OWN');
  const connection = pane.locator('.target select').first();
  await connection.selectOption({ label: 'Reports' });
  await expect(target).toHaveValue('GCEN_OWN');
  await connection.selectOption({ label: 'Gateway' });
  await expect(target).toHaveValue('ITFS4_OWN');
  await pane.getByLabel('Pouze názvy a typy').check();
  await pane.getByRole('button', { name: 'Porovnat', exact: true }).click();
  await expect(pane.locator('tr.both').first()).toBeVisible();
  await pane.getByText('Změnit nastavení').click();
  await expect(target).toHaveValue('ITFS4_OWN');
  expect(requests).toHaveLength(0);
});

test('schema list loads only on demand and is shared by session', async ({
  page,
}) => {
  const requests = [];
  page.on('request', (request) => {
    if (request.url().includes('/schemas')) requests.push(request.url());
  });
  await mockOracle(page, undefined, {
    username: 'xxx',
    proxySchema: 'itfs4_own',
  });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await openOracleComparison(page);
  const pane = page.locator('.comparison');
  const source = pane.locator('.source select').last();
  const target = pane.locator('.target select').last();
  await expect(source).toHaveValue('ITFS4_OWN');
  await expect(target).toHaveValue('ITFS4_OWN');
  await source.focus();
  await source.press('Tab');
  expect(requests).toHaveLength(0);
  await chooseProd(pane);
  await expect(source).toHaveValue('ITFS4_OWN');
  await expect(target).toHaveValue('PROD');
  await source.press('ArrowDown');
  await expect(source).toHaveValue('DEV');
  await pane.getByLabel('Pouze názvy a typy').check();
  await pane.getByRole('button', { name: 'Porovnat', exact: true }).click();
  await expect(pane.locator('tr.missingTarget')).toBeVisible();
  expect(requests).toHaveLength(1);
});

test('match Oracle SYS indexes and remember strict comparison', async ({
  page,
}) => {
  let requests = 0;
  await mockOracle(page, () => requests++);
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await openOracleComparison(page);
  const pane = page.locator('.comparison');
  const ignore = pane.getByLabel(/Ignorovat názvy indexů SYS_/);
  const run = pane.getByRole('button', { name: 'Porovnat', exact: true });
  await chooseProd(pane);
  await expect(ignore).toHaveCount(0);
  await pane.getByText('Zrušit výběr', { exact: true }).click();
  await pane.getByLabel('Indexy', { exact: true }).check();
  await pane.getByLabel('Zahrnout názvy').fill('SYS_*');
  await expect(ignore).toBeChecked();
  await run.click();
  await pane.getByRole('button', { name: /Shodné/ }).click();
  await expect(pane.locator('tr.equal')).toHaveCount(1);
  expect(requests).toBe(2);
  await pane.locator('tr.equal').click();
  const modal = page.getByRole('dialog');
  await expect(modal.locator('.source code')).toContainText('SYS_C00127946');
  await expect(modal.locator('.target code')).toContainText('SYS_C00801626');
  await expect(modal.locator('.changed, .migration')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await pane.getByText('Změnit nastavení').click();
  await ignore.uncheck();
  const before = requests;
  await run.click();
  await expect(pane.locator('tr.missingSource')).toContainText('SYS_C00801626');
  await expect(pane.locator('tr.missingTarget')).toContainText('SYS_C00127946');
  expect(requests).toBe(before);
  await page.reload();
  await openOracleComparison(page);
  await expect(ignore).not.toBeChecked();
  await chooseProd(pane);
  await ignore.check();
  await pane.getByLabel('Tabulky', { exact: true }).check();
  await pane.getByLabel(/Ignorovat podmínky uložení/).uncheck();
  await pane.getByLabel('Zahrnout názvy').fill('IX_ID, INVOICES, SYS_*');
  await run.click();
  await expect(pane.locator('tr.different')).toContainText('INVOICES');
  await pane.getByRole('button', { name: /Shodné/ }).click();
  await expect(pane.locator('tr.equal')).toHaveCount(2);
});

test('merge packages, compact source and refresh only checked rows', async ({
  page,
}) => {
  const calls = [];
  let fixed = false;
  await mockOracle(page, (body) => {
    calls.push(body);
    return body.names.map((name) => {
      if (body.type === 'PACKAGE')
        return { definition: 'PACKAGE ' + name + ' AS\nEND;' };
      const n = fixed || body.schema === 'DEV' ? 123 : 129;
      const lines = Array.from(
        { length: 35 },
        (_, i) =>
          '  x' +
          i +
          ' constant number := ' +
          ([10, 24].includes(i) ? n : i) +
          ';',
      );
      return {
        definition: ['PACKAGE BODY ' + name + ' AS', ...lines, 'END;'].join(
          '\n',
        ),
      };
    });
  });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await openOracleComparison(page);
  const pane = page.locator('.comparison');
  await chooseProd(pane);
  await pane.getByText('Zrušit výběr', { exact: true }).click();
  await pane.getByLabel('Balíčky', { exact: true }).check();
  const merge = pane.getByLabel(/Porovnat specifikaci/);
  await expect(merge).not.toBeChecked();
  await merge.check();
  await pane.getByRole('button', { name: 'Porovnat', exact: true }).click();
  await expect(pane.locator('tr.different')).toHaveCount(2);
  const item = pane.locator('tr.different').filter({ hasText: 'PK_CHANGED' });
  await expect(item.locator('td').nth(2)).toHaveText('PACKAGE');
  await item.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('h2')).toHaveText('PACKAGE · Rozdílné');
  const code = dialog.locator('.source .diff-code');
  await expect(code).toContainText('PACKAGE PK_CHANGED');
  await expect(code).toContainText('PACKAGE BODY PK_CHANGED');
  await expect(code.locator('mark')).toHaveText(['3', '3']);
  const compact = dialog.getByRole('button', { name: /Zhuštěné/ });
  await compact.click();
  await expect(code.locator('code')).toHaveCount(14);
  await expect(code.locator('.diff-elision')).toHaveCount(3);
  await expect(code.locator('code').first()).toContainText('x7 ');
  await dialog.getByRole('button', { name: 'Další rozdíl' }).click();
  await expect(code.locator('.focus')).toContainText('x24 ');
  await compact.click();
  await expect(code.locator('.focus')).toContainText('x24 ');
  await expect(code.locator('code')).toHaveCount(40);
  await page.keyboard.press('Escape');
  const all = pane.getByRole('button', { name: 'Porovnat vše' });
  await expect(all).toBeVisible();
  await pane.locator('.compare-grouping input').check();
  const group = pane.locator('.compare-group');
  await expect(group).toHaveText('PACKAGE (2)');
  await group.locator('button').click();
  await expect(item).toHaveCount(0);
  await group.locator('button').click();
  await group.locator('input').check();
  await expect(all).toBeVisible();
  await pane.locator('thead input').uncheck();
  await item.locator('input').check();
  await expect(dialog).toHaveCount(0);
  const repeat = pane.getByRole('button', { name: 'Porovnat znovu (1)' });
  await expect(repeat).toBeVisible();
  const grouping = pane.locator('.compare-grouping select');
  await grouping.selectOption('statusType');
  await expect(group).toHaveText(['Rozdílné (2)', 'PACKAGE (2)']);
  await expect(group.nth(1).locator('input')).toHaveJSProperty(
    'indeterminate',
    true,
  );
  fixed = true;
  calls.length = 0;
  await repeat.click();
  await expect(pane.locator('tr.different')).toHaveCount(1);
  await expect(pane.locator('tr.different')).toContainText('ISA_PK_COMMON');
  expect(calls).toHaveLength(4);
  expect(calls.every((c) => c.names.join() === 'PK_CHANGED')).toBe(true);
  await pane.getByRole('button', { name: /^Vše 2/ }).click();
  await expect(group).toHaveText([
    'Rozdílné (1)',
    'PACKAGE (1)',
    'Shodné (1)',
    'PACKAGE (1)',
  ]);
  await group.nth(1).locator('button').click();
  await expect(pane.locator('tr.different')).toHaveCount(0);
  await expect(pane.locator('tr.equal')).toHaveCount(1);
  await grouping.selectOption('typeStatus');
  await expect(group).toHaveText(['PACKAGE (2)', 'Rozdílné (1)', 'Shodné (1)']);
  const parent = group.first().locator('input');
  await group.nth(1).locator('input').check();
  await expect(parent).toHaveJSProperty('indeterminate', true);
  await expect(repeat).toBeVisible();
  await group.nth(2).locator('button').click();
  await expect(pane.locator('tr.equal')).toHaveCount(0);
  await parent.check();
  await expect(pane.locator('thead input')).toBeChecked();
  await parent.uncheck();
  await grouping.selectOption('status');
  await expect(group).toHaveCount(2);
  await expect(pane.locator('tr.equal')).toContainText('PK_CHANGED');
  await pane.getByRole('button', { name: 'Sbalit vše' }).click();
  await expect(pane.locator('tr.equal')).toHaveCount(0);
  await pane.getByRole('button', { name: 'Rozbalit vše' }).click();
  await expect(pane.locator('tr.equal')).toHaveCount(1);
  await all.click();
  await expect(pane.locator('tr.different')).toHaveCount(0);
  await pane.getByText('Změnit nastavení').click();
  await merge.uncheck();
  await pane.getByLabel('Těla balíčků', { exact: true }).check();
  await pane.getByRole('button', { name: 'Porovnat', exact: true }).click();
  await pane.getByRole('button', { name: /^Vše 4/ }).click();
  await expect(pane.locator('tr.equal')).toHaveCount(4);
  await grouping.selectOption('statusType');
  await expect(group).toHaveText([
    'Shodné (4)',
    'PACKAGE (2)',
    'PACKAGE BODY (2)',
  ]);
  await pane.getByRole('button', { name: 'Sbalit vše' }).click();
  await expect(group).toHaveCount(1);
  await pane.getByRole('button', { name: 'Rozbalit vše' }).click();
  await expect(pane.locator('tr.equal')).toHaveCount(4);
});

test('sequence rules affect matching, detail and preview', async ({ page }) => {
  await mockOracle(page);
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await openOracleComparison(page);
  const pane = page.locator('.comparison');
  const rules = pane.locator('.sequence-rules');
  const current = rules.getByLabel('Porovnat aktuální hodnotu');
  const minimum = rules.getByLabel('Porovnat MINVALUE');
  const recreate = rules.getByLabel(/DROP a CREATE/);
  const run = pane.getByRole('button', { name: 'Porovnat', exact: true });
  const edit = pane.getByText('Změnit nastavení');
  const different = pane.locator('tr.different');
  await chooseProd(pane);
  await expect(rules).toHaveCount(0);
  await pane.getByText('Zrušit výběr', { exact: true }).click();
  await pane.getByLabel('Sekvence', { exact: true }).check();
  await expect(current).not.toBeChecked();
  await expect(minimum).not.toBeChecked();
  await expect(recreate).toBeChecked();
  await run.click();
  await expect(different).toContainText('SEQ_CACHE');
  await different.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.source')).not.toContainText('MINVALUE');
  await expect(dialog.locator('.migrate-target pre')).toContainText(
    'DROP SEQUENCE "PROD"."SEQ_CACHE";',
  );
  await expect(dialog.locator('.migrate-target pre')).toContainText('CACHE 50');
  await expect(dialog.locator('.migrate-source pre')).toContainText(
    'DROP SEQUENCE "DEV"."SEQ_CACHE";',
  );
  await expect(dialog.locator('.migrate-source pre')).toContainText('CACHE 20');
  await page.keyboard.press('Escape');
  await edit.click();
  await current.check();
  await recreate.uncheck();
  await run.click();
  await expect(different).toHaveCount(2);
  await different.filter({ hasText: 'SEQ_COUNTER' }).click();
  await expect(dialog.locator('.source')).toContainText('START WITH 200');
  await expect(dialog.locator('.migrate-target pre')).toContainText(
    'ALTER SEQUENCE "PROD"."SEQ_COUNTER" RESTART START WITH 200;',
  );
  await expect(dialog.locator('.migrate-source pre')).toContainText(
    'ALTER SEQUENCE "DEV"."SEQ_COUNTER" RESTART START WITH 100;',
  );
  await page.keyboard.press('Escape');
  await edit.click();
  await current.uncheck();
  await minimum.check();
  await run.click();
  await expect(different).toHaveCount(2);
  await expect(different.filter({ hasText: 'SEQ_MIN' })).toBeVisible();
  await page.reload();
  await openOracleComparison(page);
  await expect(minimum).toBeChecked();
  await expect(current).not.toBeChecked();
  await expect(recreate).not.toBeChecked();
});

test('restore only comparison preferences after reload', async ({ page }) => {
  await mockOracle(page);
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await openOracleComparison(page);
  const pane = page.locator('.comparison');
  const target = pane.locator('.target select').last();
  const views = pane.getByLabel('Pohledy', { exact: true });
  const packages = pane.getByLabel('Balíčky', { exact: true });
  const include = pane.getByLabel('Zahrnout názvy');
  const exclude = pane.getByLabel('Vynechat názvy');
  const storage = pane.getByLabel(/Ignorovat podmínky uložení/);
  const format = pane.getByLabel('Formátovat před porovnáním');
  const names = pane.getByLabel('Pouze názvy a typy');
  await chooseProd(pane);
  await views.uncheck();
  await packages.check();
  await include.fill('ISA_*, APP_*');
  await exclude.fill('TMP_*');
  await storage.uncheck();
  await format.check();
  await names.check();
  await page.reload();
  await openOracleComparison(page);
  await expect(names).toBeChecked();
  await expect(target).toHaveValue('DEV');
  await expect(views).not.toBeChecked();
  await expect(packages).toBeChecked();
  await expect(include).toHaveValue('ISA_*, APP_*');
  await expect(exclude).toHaveValue('TMP_*');
  await pane.getByLabel('Definice (DDL)').check();
  await expect(storage).not.toBeChecked();
  await expect(format).toBeChecked();
});

test('compare Oracle schemas, filters, errors and side-by-side DDL', async ({
  page,
}) => {
  let requests = 0;
  let hold;
  await mockOracle(page, async () => {
    requests++;
    if (hold) await hold;
  });
  await page.setViewportSize({ width: 1550, height: 950 });
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page
    .locator('.connection-select')
    .filter({ hasText: 'Reports' })
    .dblclick();
  await expect(page.locator('.worksheet-binding')).toContainText('Reports');
  await page.locator('.compare-open').click();
  const pane = page.locator('.comparison');
  await chooseProd(pane);
  await pane.getByText('Zrušit výběr', { exact: true }).click();
  await pane.getByLabel('Balíčky', { exact: true }).check();
  const rules = pane.locator('.compare-code-rules');
  const submit = pane.getByRole('button', { name: 'Porovnat', exact: true });
  const edit = pane.getByText('Změnit nastavení');
  const quotes = rules.getByLabel('Ignorovat dvojité uvozovky');
  const sensitive = rules.getByLabel('Rozlišovat velikost písmen');
  const format = rules.getByLabel('Formátovat před porovnáním');
  await expect(quotes).toBeChecked();
  await expect(sensitive).not.toBeChecked();
  await expect(rules.getByLabel('Ignorovat mezery')).toBeChecked();
  await expect(rules.getByLabel('Ignorovat komentáře')).not.toBeChecked();
  await expect(format).not.toBeChecked();
  await page.screenshot({ path: 'test-results/compare-plsql.png' });
  await submit.click();
  await pane.locator('tr.different').click();
  const changed = page.locator('.compare-diff .source .changed');
  await expect(page.locator('.compare-diff .migration')).toHaveCount(0);
  await expect(changed).toHaveCount(1);
  await expect(changed).toContainText("'abc'");
  await page.keyboard.press('Escape');
  await pane.getByRole('button', { name: /Shodné/ }).click();
  await expect(pane.locator('tr.equal')).toContainText('ISA_PK_COMMON');
  await edit.click();
  await sensitive.check();
  await submit.click();
  const common = pane
    .locator('tr.different')
    .filter({ hasText: 'ISA_PK_COMMON' });
  await expect(common).toBeVisible();
  await edit.click();
  await sensitive.uncheck();
  await quotes.uncheck();
  await format.check();
  await submit.click();
  await common.click();
  await expect(
    page.locator('.source .diff-code .changed').first(),
  ).toContainText('isa_pk_common AS');
  await page.keyboard.press('Escape');
  await edit.click();
  await quotes.check();
  await submit.click();
  await expect(pane.getByRole('button', { name: /Shodné/ })).toBeVisible();
  await edit.click();
  await format.uncheck();
  await pane.getByLabel('Balíčky', { exact: true }).uncheck();
  await pane.getByLabel('Tabulky', { exact: true }).check();
  await pane.getByLabel('Pohledy', { exact: true }).check();
  const noInmemory = pane.getByLabel(/Ignorovat koncové NO INMEMORY/);
  const storage = pane.getByLabel(/Ignorovat podmínky uložení/);
  await expect(storage).toBeChecked();
  await expect(noInmemory).toBeChecked();
  await pane.getByLabel('Vynechat názvy').fill('TMP_*');
  await page.screenshot({ path: 'test-results/compare-form.png' });
  await pane.getByRole('button', { name: 'Porovnat', exact: true }).click();
  await expect(pane.locator('tr.different')).toContainText('INVOICES');
  await expect(pane.locator('tr.failed')).toContainText('ARCHIVE');
  await expect(pane.locator('tbody tr')).toHaveCount(4);
  await page.screenshot({ path: 'test-results/compare-results.png' });
  await pane.locator('tr.different').click();
  const modal = page.getByRole('dialog');
  await expect(modal.locator('.diff-grid section').first()).toContainText(
    'DEV',
  );
  await expect(modal.locator('.diff-grid section').last()).toContainText(
    'PROD',
  );
  await expect(modal.locator('.migration-grid section').first()).toHaveClass(
    'migrate-source',
  );
  await expect(modal.locator('.source mark').first()).toHaveText('12');
  await expect(modal.locator('.target mark').first()).toHaveText('8');
  await expect(modal.locator('.target .changed').first()).toContainText('8,2');
  await expect(modal.locator('.source .changed').first()).toContainText('12,2');
  await expect(modal.locator('.target')).toContainText('NO INMEMORY');
  await expect(modal.locator('.source')).not.toContainText('STORE AS');
  const leftSql = modal.locator('.migrate-target pre');
  const rightSql = modal.locator('.migrate-source pre');
  await expect(leftSql).toContainText(
    'ALTER TABLE "PROD"."INVOICES" ADD ("TAX" NUMBER(8,2));',
  );
  await expect(rightSql).toContainText(
    'ALTER TABLE "DEV"."INVOICES" DROP COLUMN "TAX";',
  );
  await expect(leftSql).toContainText('MODIFY ("TOTAL" NUMBER(12,2))');
  await expect(rightSql).toContainText('MODIFY ("TOTAL" NUMBER(8,2))');
  await expect(modal.locator('.migrate-target')).toContainText(
    'Pořadí sloupců zůstane odlišné',
  );
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (value) => {
      window.copied = value;
    };
  });
  await modal.locator('.migrate-target button').click();
  expect(await page.evaluate(() => window.copied)).toBe(
    await leftSql.textContent(),
  );
  await modal.locator('.migration-bar').click();
  await expect(leftSql).toBeHidden();
  await modal.locator('.migration-bar').click();
  await expect(rightSql).toBeVisible();
  const left = modal.locator('.source .diff-scroll');
  const right = modal.locator('.target .diff-scroll');
  const offset = (pane) => pane.evaluate((el) => el.scrollLeft);
  await right.evaluate((el) => (el.scrollLeft = 800));
  await expect.poll(() => offset(left)).toBe(800);
  await left.evaluate((el) => (el.scrollLeft = 120));
  await expect.poll(() => offset(right)).toBe(120);
  await right.evaluate((el) => (el.scrollLeft = 0));
  await expect.poll(() => offset(left)).toBe(0);
  await expect(
    modal
      .locator('.changed')
      .filter({ hasText: /CHECK|PRIMARY KEY|USING INDEX/ }),
  ).toHaveCount(0);
  await expect(
    modal.locator('.target .changed').filter({
      hasText: 'NO INMEMORY',
    }),
  ).toHaveCount(0);
  await page.screenshot({ path: 'test-results/compare-diff.png' });
  await page.keyboard.press('Escape');
  await pane.locator('tr.failed').click();
  await expect(modal).toContainText('ORA-01031');
  await page.keyboard.press('Escape');
  await pane.getByRole('button', { name: /Shodné/ }).click();
  await expect(pane.locator('tbody tr')).toContainText('PAYMENTS');
  await pane.getByText('Změnit nastavení').click();
  await storage.uncheck();
  const request = page.waitForRequest((req) => req.url().endsWith('/compare'));
  await submit.click();
  expect((await request).postDataJSON().options.includeStorage).toBe(true);
  await pane.locator('tr.different').filter({ hasText: 'PAYMENTS' }).click();
  await expect(modal.locator('.source')).toContainText('SYS_LOB1$$');
  await page.keyboard.press('Escape');
  await edit.click();
  await storage.check();
  await noInmemory.uncheck();
  await submit.click();
  await expect(pane.locator('tr.different')).toHaveCount(2);
  await edit.click();
  await pane.getByLabel('Pouze názvy a typy').check();
  await expect(noInmemory).toHaveCount(0);
  await expect(storage).toHaveCount(0);
  const before = requests;
  const run = pane.getByRole('button', { name: 'Porovnat', exact: true });
  await run.click();
  await expect(pane.locator('tr.both')).toHaveCount(3);
  expect(requests).toBe(before);
  await pane.getByText('Změnit nastavení').click();
  await pane.getByLabel('Definice (DDL)').check();
  let release;
  hold = new Promise((resolve) => (release = resolve));
  await run.click();
  await expect.poll(() => requests).toBe(before + 1);
  await page.locator('.query-tab').first().getByRole('tab').click();
  await expect(pane).toBeHidden();
  await page.getByRole('tab', { name: 'Porovnání' }).click();
  await pane.locator('.compare-progress button').click();
  release();
  await expect(pane.getByRole('alert')).toContainText('zastaveno');
  expect(requests).toBe(before + 1);
  await page.locator('.theme-picker select').selectOption('light');
  await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
  await pane.getByText('Compare objects', { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(
    pane.getByRole('button', { name: 'Compare', exact: true }),
  ).toBeInViewport();
  await page.screenshot({ path: 'test-results/compare-mobile.png' });
});
