import { test, expect } from './fixtures';

test('SQLite monitor shows local SQL and files in its own tab', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  const open = page.getByRole('button', {
    name: 'Prohlížeč relací',
    exact: true,
  });
  await open.click();
  const pane = page.locator('.session-browser');
  await expect(pane.locator('.session-row')).toContainText('Demo');
  await expect(pane.locator('.monitor-filters')).toHaveCount(0);
  await pane.getByRole('button', { name: 'Poslední SQL' }).click();
  await expect(pane.locator('code')).toContainText('FROM customers');
  const format = pane.getByLabel('Formátovat SQL');
  await format.check();
  await expect(pane.locator('code')).toContainText(/\nFROM\n/);
  await page.reload();
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await open.click();
  await pane.getByRole('button', { name: 'Poslední SQL' }).click();
  await expect(format).toBeChecked();
  await expect(pane.locator('code')).toContainText(/\nFROM\n/);
  await expect(pane.getByText('Plán provedení')).toHaveCount(0);
  await pane.getByRole('button', { name: 'Připojené soubory' }).click();
  await expect(pane.locator('.monitor-sub')).toContainText('demo.sqlite');
  await expect(page.locator('.query-activity:visible')).toContainText(
    'PRAGMA database_list',
  );
  await page.screenshot({ path: 'test-results/session-local.png' });
  await page.keyboard.press('F9');
  await open.click();
  await expect(page.locator('.query-tab')).toHaveCount(2);
  await page.locator('.new-tab-button').click();
  await expect(page.locator('.worksheet-binding')).toContainText('Demo');
  await page.getByRole('tab', { name: 'Prohlížeč relací' }).click();
  await expect(pane.locator('.monitor-sub')).toContainText('demo.sqlite');
  await page
    .locator('.connection-select')
    .filter({ hasText: 'Demo' })
    .locator('..')
    .locator('.account-disconnect')
    .first()
    .click();
  await expect(pane).toHaveCount(0);
  await expect(open).toBeDisabled();
  await expect(page.locator('.query-tab')).toHaveCount(2);
});

test('Oracle monitor groups, filters and refreshes sessions', async ({
  page,
}) => {
  const profile = {
    id: 'monitor-oracle',
    type: 'oracle',
    name: 'Reporting',
    username: 'SALES',
    host: 'db.test',
    port: 1521,
    database: 'DEMO',
    readOnly: true,
    hasSavedPassword: true,
  };
  await page.route('**/api/connections', async (route) => {
    const data = await (await route.fetch()).json();
    await route.fulfill({ json: [...data, profile] });
  });
  const calls = [];
  await page.route(
    '**/api/connections/monitor-oracle/connect',
    async (route) => {
      const response = await page.request.post(
        '/api/connections/demo-sqlite/connect',
        { data: {} },
      );
      const { sessionId } = await response.json();
      await page.route('**/sessions/' + sessionId + '/monitor', async (req) => {
        const body = req.request().postDataJSON();
        calls.push(body);
        const rows = ['BATCH', 'SALES', 'ADMIN', 'ETL'].map((username, i) => ({
          username,
          sid: 45 + i,
          serial_no: 32 + i,
          status: i === 1 ? 'ACTIVE' : 'INACTIVE',
          program: i === 3 ? 'JDBC' : 'SQL Developer',
          machine: 'db-demo',
          osuser: 'operator',
          server: 'DEDICATED',
          terminal: 'unknown',
          type: i === 0 ? 'BACKGROUND' : 'USER',
          schemaname: i === 3 ? 'SALES' : username,
          sql_id: '5ab' + i,
        }));
        if (body.view === 'cursors')
          return req.fulfill({
            status: 400,
            json: { error: 'ORA-00942: view missing' },
          });
        if (body.view === 'plan') {
          const cursor = {
            sql_id: '5ab1',
            child_number: 0,
            plan_hash_value: 42,
          };
          const plan = [
            { ...cursor, id: 0, depth: 0, operation: 'SELECT STATEMENT' },
            {
              ...cursor,
              id: 1,
              depth: 1,
              operation: 'TABLE ACCESS',
              options: 'FULL',
              object_owner: 'SALES',
              object_name: 'ORDERS',
              cost: 8,
              cardinality: 1,
              filter_predicates: '"ID"=46',
            },
          ];
          return req.fulfill({
            json: { rows: body.session.sid === 46 ? plan : [] },
          });
        }
        if (body.view === 'previous') {
          const sql =
            'DECLARE job BINARY_INTEGER := :job; ' +
            'next_date TIMESTAMP WITH TIME ZONE := :mydate; ' +
            'broken BOOLEAN := FALSE; BEGIN process_job(job); END;';
          return req.fulfill({ json: { rows: [{ statement_text: sql }] } });
        }
        if (body.session)
          return req.fulfill({
            json: {
              rows: [
                {
                  statement_text:
                    'SELECT * FROM orders WHERE id = ' + body.session.sid,
                },
              ],
            },
          });
        if (body.view === 'waits') {
          const user = rows[1];
          return req.fulfill({
            json: {
              rows: [
                {
                  ...user,
                  sid: 10,
                  username: 'SYS',
                  program: 'SQL Developer',
                },
                {
                  ...user,
                  sid: 11,
                  username: 'APEX_240200',
                  oracle_maintained: 'Y',
                },
                {
                  ...user,
                  sid: 12,
                  username: 'GCEN_OWN',
                  schemaname: 'GCEN_OWN',
                  program: 'oracle@db (J00A)',
                  oracle_maintained: 'N',
                },
                user,
              ],
            },
          });
        }
        return req.fulfill({
          json: { rows: body.view === 'locks' ? [] : rows },
        });
      });
      await route.fulfill({ json: { profile, sessionId } });
    },
  );
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await page
    .locator('.connection-select')
    .filter({ hasText: 'Reporting' })
    .click();
  await expect(page.locator('.worksheet-binding')).toContainText('Reporting');
  await page.locator('.monitor-open').click();
  const pane = page.locator('.session-browser');
  const rows = pane.locator('.session-row');
  await expect(rows).toHaveCount(4);
  const internal = pane.getByLabel('Skrýt interní procesy Oracle');
  const connected = pane.getByLabel('Jen připojená schémata');
  const users = pane.getByLabel('Jen připojení uživatelé');
  const program = pane.getByLabel('Seskupit podle programu');
  const byUser = pane.getByLabel('Seskupit podle uživatele');
  const bySchema = pane.getByLabel('Seskupit podle schématu');
  const groups = pane.locator('.session-group');
  await bySchema.check();
  await expect(program).not.toBeChecked();
  await expect(groups).toHaveCount(3);
  const sales = groups.filter({ hasText: 'SALES' });
  await expect(sales).toContainText('2');
  await sales.getByRole('button').click();
  await expect(rows).toHaveCount(2);
  await byUser.check();
  await expect(bySchema).not.toBeChecked();
  await expect(groups).toHaveCount(4);
  await expect(sales).toContainText('1');
  await expect(rows).toHaveCount(4);
  await byUser.uncheck();
  await expect(groups).toHaveCount(0);
  await program.check();
  await expect(groups).toHaveCount(2);
  await internal.check();
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: 'BATCH' })).toHaveCount(0);
  await connected.check();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'ETL' })).toHaveCount(1);
  await users.check();
  await expect(rows).toHaveCount(1);
  await expect(rows.filter({ hasText: 'ETL' })).toHaveCount(0);
  await connected.uncheck();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('SALES');
  await users.uncheck();
  await connected.check();
  await pane.getByLabel('Jen aktivní').check();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('SALES');
  await pane.getByLabel('Jen aktivní').uncheck();
  await connected.uncheck();
  await internal.uncheck();
  await expect(rows).toHaveCount(4);
  expect(calls).toEqual([{ view: 'sessions' }]);
  await pane.getByRole('button', { name: 'Sbalit vše' }).click();
  await expect(rows).toHaveCount(0);
  await pane.getByRole('button', { name: 'Rozbalit vše' }).click();
  await expect(rows).toHaveCount(4);
  await pane.getByRole('button', { name: /JDBC/ }).click();
  await expect(rows).toHaveCount(3);
  await rows.filter({ hasText: 'SALES' }).first().click();
  await pane.getByRole('button', { name: 'Aktuální SQL' }).click();
  const code = pane.locator('code');
  await expect(code).toContainText('id = 46');
  await expect(code.locator('.syntax-keyword').first()).toHaveText('SELECT');
  expect(calls.at(-1)).toEqual({
    view: 'statement',
    session: { sid: 46, serial_no: 33 },
  });
  const original = await code.textContent();
  const requests = calls.length;
  const format = pane.getByRole('checkbox', { name: 'Formátovat SQL' });
  await expect(format).not.toBeChecked();
  await format.check();
  await expect(code).toContainText(/\nFROM\n/);
  const formatted = await code.textContent();
  expect(formatted).toContain('\nFROM\n');
  await expect(code.locator('.syntax-keyword').first()).toHaveText('SELECT');
  await page.screenshot({ path: 'test-results/session-oracle.png' });
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copiedStatement = text;
        },
      },
    });
  });
  await pane.getByRole('button', { name: 'Kopírovat' }).click();
  expect(await page.evaluate(() => window.copiedStatement)).toBe(formatted);
  await expect(page.locator('.toast-message')).toContainText('SQL příkaz');
  await format.uncheck();
  expect(await code.textContent()).toBe(original);
  expect(calls).toHaveLength(requests);
  await format.check();
  await expect(code).toContainText(/\nFROM\n/);
  const plan = pane.getByRole('button', { name: 'Plán provedení' });
  await plan.click();
  await expect(pane.locator('.session-plan')).toContainText('SALES.ORDERS');
  await expect(pane.locator('.session-plan')).toContainText(
    'TABLE ACCESS FULL',
  );
  expect(calls.at(-1)).toEqual({
    view: 'plan',
    session: { sid: 46, serial_no: 33 },
  });
  await page.screenshot({ path: 'test-results/session-plan.png' });
  await rows.filter({ hasText: 'ADMIN' }).click();
  await expect(pane.locator('.monitor-sub')).toContainText('V$SQL_PLAN');
  await expect(pane.locator('.session-plan')).toHaveCount(0);
  await pane.getByRole('button', { name: 'Poslední SQL' }).click();
  await expect(format).toBeChecked();
  await expect(code).toContainText(/DECLARE\n  job/);
  expect(await code.textContent()).toContain(
    'TIMESTAMP WITH TIME ZONE := :mydate;\n  broken BOOLEAN',
  );
  expect(await code.textContent()).not.toContain('\n\n');
  await pane.getByRole('button', { name: 'Aktuální SQL' }).click();
  await expect(format).toBeChecked();
  await expect(code).toContainText(/\nFROM\n/);
  await pane.getByLabel('Jen aktivní').check();
  await expect(rows).toHaveCount(1);
  await pane.getByLabel('Jen aktivní').uncheck();
  await pane.getByRole('searchbox').fill('ADMIN');
  await expect(code).toContainText('id = 47');
  await expect(format).toBeChecked();
  await expect(code).toContainText(/\nFROM\n/);
  await pane.getByRole('searchbox').fill('');
  await connected.check();
  await expect(code).toContainText('id = 46');
  await connected.uncheck();
  await rows.filter({ hasText: 'ADMIN' }).click();
  await expect(code).toContainText('id = 47');
  await pane.getByRole('button', { name: 'Obnovit relace' }).click();
  await expect(code).toContainText('id = 47');
  await pane.getByRole('button', { name: 'Otevřené kurzory' }).click();
  await expect(pane.getByRole('alert')).toContainText('ORA-00942');
  await expect(rows).toHaveCount(3);
  await pane.getByLabel('Načítat detail').uncheck();
  await pane.locator('.monitor-controls').getByText('Čekání').click();
  await pane.getByLabel('Jen aktivní').check();
  await expect(rows).toHaveCount(4);
  await internal.check();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'SALES' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'GCEN_OWN' })).toHaveCount(1);
  await expect(rows.filter({ hasText: /SYS|APEX_240200/ })).toHaveCount(0);
  await expect(groups).toHaveCount(2);
  await expect(groups.filter({ hasText: 'J00A' })).toHaveCount(1);
  await internal.uncheck();
  await expect(rows).toHaveCount(4);
  await pane.getByLabel('Jen aktivní').uncheck();
  await pane.locator('.monitor-controls').getByText('Zámky').click();
  await expect(pane).toContainText('Žádné záznamy');
  await pane
    .locator('.monitor-controls')
    .getByText('Relace', { exact: true })
    .click();
  await expect(rows).toHaveCount(4);
  await page.getByRole('combobox', { name: 'Jazyk' }).selectOption('en');
  await expect(pane.getByLabel('Hide Oracle internal')).toBeVisible();
  await expect(pane.getByLabel('Only connected schemas')).toBeVisible();
  await expect(pane.getByLabel('Only connected users')).toBeVisible();
  await expect(pane.getByLabel('Group by user')).toBeVisible();
  await expect(pane.getByLabel('Group by schema')).toBeVisible();
  await page.setViewportSize({ width: 1760, height: 900 });
  const search = await pane.getByRole('searchbox').boundingBox();
  const filters = await pane.locator('.monitor-filters').boundingBox();
  expect(filters.y).toBeGreaterThan(search.y + search.height);
  await expect(
    page.getByRole('tab', { name: 'Session Browser' }),
  ).toBeVisible();
  await page.locator('.theme-toggle').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await expect(page.locator('.monitor-open')).toBeInViewport({ ratio: 1 });
  await pane.getByLabel('Fetch details').check();
  await pane.getByRole('button', { name: 'Current statement' }).click();
  await expect(code).toBeVisible();
  const formatEnglish = pane.getByRole('checkbox', { name: 'Format SQL' });
  await expect(formatEnglish).toBeChecked();
  await expect(formatEnglish).toBeInViewport();
  await expect(code).toContainText(/\nFROM\n/);
  await page.screenshot({ path: 'test-results/session-mobile.png' });
  await page.clock.install();
  await pane.getByLabel('Interval in seconds').fill('5');
  const count = calls.length;
  await pane.getByLabel('Auto refresh').check();
  await page.clock.fastForward(5100);
  await expect.poll(() => calls.length, { timeout: 8500 }).toBe(count + 2);
  await expect(formatEnglish).toBeChecked();
  expect(await code.textContent()).toContain('\nFROM\n');
  await page.getByRole('tab', { name: /Query/ }).first().click();
  await expect(pane).toHaveCount(0);
  await page.clock.fastForward(6000);
  expect(calls).toHaveLength(count + 2);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
