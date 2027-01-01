import { test, expect } from './fixtures';
import { bindWorksheet, createWorksheet } from '../../client/workspace.js';

async function open(page) {
  await page.goto('/');
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  return page.getByRole('textbox', { name: 'SQL editor', exact: true });
}
async function caret(editor, position, end = position) {
  await editor.evaluate(
    (element, [start, finish]) => {
      element.focus();
      element.setSelectionRange(start, finish);
    },
    [position, end],
  );
}

test('F9 pauses before marked SQL and resumes without replay', async ({
  page,
}) => {
  const editor = await open(page);
  const sent = [];
  page.on('request', (request) => {
    if (/\/sessions\/[^/]+\/query$/.test(request.url()))
      sent.push(request.postDataJSON().sql);
  });
  const queries = ['SELECT 751;', 'SELECT\n  752;', 'SELECT 753;'];
  const script = queries.join('\n');
  await editor.fill(script);
  await caret(editor, 0);
  const stops = page.locator('.breakpoint');
  for (const i of [0, 2, 3]) await stops.nth(i).click();
  for (const [index, row] of [0, 2, 3].entries()) {
    await editor.press('F9');
    await expect(stops.nth(row)).toHaveClass(/paused/);
    await expect(editor).toHaveJSProperty(
      'selectionStart',
      script.split('\n').slice(0, row).join('\n').length + Number(row > 0),
    );
    expect(sent).toEqual(queries.slice(0, index));
  }
  await editor.press('F9');
  await expect(page.getByRole('cell', { name: '753' })).toBeVisible();
  expect(sent).toEqual(queries);
  await stops.nth(0).click();
  await expect(stops.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await editor.fill('\n' + script);
  await expect(stops.nth(4)).toHaveAttribute('aria-pressed', 'true');
});

test('Ctrl+D inserts an indented output line and supports undo', async ({
  page,
}) => {
  const editor = await open(page);
  const script = 'BEGIN\n  x := 42;\nEND;';
  await editor.fill(script);
  await caret(editor, 10);
  await editor.press('Control+d');
  const result = "BEGIN\n  x := 42;\n  DBMS_OUTPUT.PUT_LINE('');\nEND;";
  await expect(editor).toHaveValue(result);
  const inside = result.indexOf("''") + 1;
  await expect(editor).toHaveJSProperty('selectionStart', inside);
  await expect(editor).toHaveJSProperty('selectionEnd', inside);
  await editor.press('Control+z');
  await expect(editor).toHaveValue(script);
});

test('Ctrl+D reuses a blank line and typing fills the output string', async ({
  page,
}) => {
  const editor = await open(page);
  await editor.fill('BEGIN\n  \nEND;');
  await caret(editor, 8);
  await editor.press('Control+d');
  await page.keyboard.type('Test');
  await expect(editor).toHaveValue(
    "BEGIN\n  DBMS_OUTPUT.PUT_LINE('Test');\nEND;",
  );
  await editor.fill('');
  await editor.press('Control+d');
  await expect(editor).toHaveValue("DBMS_OUTPUT.PUT_LINE('');");
});

test(
  'F8 runs only the multiline statement under the ' +
    'cursor and Ctrl+Enter keeps selection ' +
    'behavior',
  async ({ page }) => {
    const editor = await open(page),
      sent = [];
    page.on('request', (request) => {
      if (/\/sessions\/[^/]+\/query$/.test(request.url()))
        sent.push(request.postDataJSON().sql);
    });
    const script =
      "SELECT 111 AS marker;\nSELECT\n  'second;value' " +
      'AS marker;\nSELECT 333 AS ' +
      'marker;';
    await editor.fill(script);
    await caret(editor, script.indexOf('second') + 3);
    await editor.press('F8');
    await expect(
      page.getByRole('cell', { name: 'second;value', exact: true }),
    ).toBeVisible();
    expect(sent).toEqual(["SELECT\n  'second;value' AS marker;"]);
    await expect(editor).toHaveValue(script);
    // The shortcut works from the results pane without dispatching twice.
    await page.getByRole('button', { name: /^Výsledky/ }).click();
    await page.keyboard.press('F8');
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toBe(sent[0]);
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const last = script.indexOf('SELECT 333');
    await caret(editor, last, script.length);
    await editor.press('Control+Enter');
    await expect(
      page.getByRole('cell', { name: '333', exact: true }),
    ).toBeVisible();
    expect(sent[2]).toBe('SELECT 333 AS marker;');
    await expect(page.locator('.statement-mark.succeeded')).toHaveCount(2);
    await expect(page.locator('.statement-mark').first()).toHaveAttribute(
      'aria-label',
      /Řádek 2/,
    );
    await expect(page.locator('.statement-mark').last()).toHaveAttribute(
      'aria-label',
      /Řádek 4/,
    );
  },
);

test(
  'F9 runs the suffix from the current line in ' +
    'order and logs each ' +
    'statement',
  async ({ page }) => {
    const editor = await open(page),
      sent = [];
    page.on('request', (request) => {
      if (/\/sessions\/[^/]+\/query$/.test(request.url()))
        sent.push(request.postDataJSON().sql);
    });
    const script =
      'SELECT 741 AS marker;\nSELECT 742 AS marker;\nSELECT 743 AS marker;';
    await editor.fill(script);
    await caret(editor, script.indexOf('742') + 1);
    await editor.press('F9');
    await expect(
      page.getByRole('cell', { name: '743', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.toast-message')).toContainText(
      'Dokončeno příkazů: 2',
    );
    expect(sent).toEqual(['SELECT 742 AS marker;', 'SELECT 743 AS marker;']);
    await expect(page.locator('.statement-mark.succeeded')).toHaveCount(2);
    expect(await editor.evaluate((el) => el.selectionStart)).toBe(
      script.length,
    );
    const history = await (await page.request.get('/api/history')).json();
    expect(history.slice(0, 2).map((item) => item.sql)).toEqual([
      'SELECT 743 AS marker;',
      'SELECT 742 AS marker;',
    ]);
    await expect(editor).toHaveValue(script);
  },
);

test(
  'F9 stops on the first SQL error and does not ' + 'send later statements',
  async ({ page }) => {
    const editor = await open(page),
      sent = [];
    page.on('request', (request) => {
      if (/\/sessions\/[^/]+\/query$/.test(request.url()))
        sent.push(request.postDataJSON().sql);
    });
    await editor.fill(
      'SELECT 751 AS marker;\nSELECT missing_field FROM ' +
        'customers;\nSELECT 753 AS ' +
        'marker;',
    );
    await caret(editor, 0);
    await editor.press('F9');
    await expect(
      page.getByRole('heading', {
        name: 'Dotaz se nepodařilo provést',
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator('.toast-message')).toContainText(
      'Sada zastavena u příkazu 2 z 3',
    );
    expect(sent).toEqual([
      'SELECT 751 AS marker;',
      'SELECT missing_field FROM customers;',
    ]);
    await expect(
      page.getByRole('cell', { name: '751', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.query-error')).toContainText(
      'Zobrazen je výsledek posledního úspěšného příkazu.',
    );
    await expect(page.getByText('Dotaz dokončen')).not.toBeVisible();
    await expect(
      page.getByRole('switch', { name: 'Zastavit při chybě' }),
    ).toBeChecked();
    await expect(page.locator('.statement-mark.succeeded')).toHaveCount(1);
    await expect(page.locator('.statement-mark.failed')).toHaveCount(1);
    expect(await editor.evaluate((el) => el.selectionStart)).toBe(
      'SELECT 751 AS marker;'.length,
    );
  },
);

test('F9 can continue after an error and keeps marks per tab', async ({
  page,
}) => {
  const editor = await open(page);
  const toggle = page.getByRole('switch', { name: 'Zastavit při chybě' });
  const sql = [
    '-- comment',
    'SELECT 771;',
    'SELECT missing FROM customers;',
    'SELECT',
    '  773;',
    '',
  ].join('\n');
  await editor.fill(sql);
  await caret(editor, 0);
  await toggle.uncheck();
  await page.keyboard.press('F9');
  await expect(page.getByRole('cell', { name: '773' })).toBeVisible();
  await expect(page.locator('.query-error')).toHaveCount(0);
  await expect(page.getByText('Dotaz dokončen')).toBeVisible();
  await expect(page.locator('.toast-message')).toContainText('chyb: 1');
  await expect(page.locator('.statement-mark.succeeded')).toHaveCount(2);
  await expect(page.locator('.statement-mark.failed')).toHaveAttribute(
    'aria-label',
    /Řádek 3/,
  );
  await expect(editor).toBeFocused();
  expect(await editor.evaluate((el) => el.selectionStart)).toBe(sql.length - 1);
  await page.locator('.editor-panel').screenshot({
    path: 'test-results/batch.png',
  });
  await page.locator('.new-tab-button').click();
  await expect(toggle).toBeChecked();
  await expect(page.locator('.statement-mark')).toHaveCount(0);
  await page.locator('.query-tab [role=tab]').first().click();
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('.statement-mark')).toHaveCount(3);
  await editor.fill('SELECT missing FROM customers;\nSELECT 2;');
  await expect(page.locator('.statement-mark')).toHaveCount(0);
  await toggle.check();
  await caret(editor, 5);
  await editor.press('F9');
  await expect(page.locator('.statement-mark.failed')).toHaveCount(1);
  expect(await editor.evaluate((el) => el.selectionStart)).toBe(5);
});

test('F9 shows a final error even when Stop on error is off', async ({
  page,
}) => {
  const editor = await open(page);
  await editor.fill('SELECT 781;\nSELECT missing FROM customers;');
  await caret(editor, 0);
  await page.getByRole('switch', { name: 'Zastavit při chybě' }).uncheck();
  await editor.press('F9');
  await expect(page.locator('.query-error')).toContainText('missing');
  await expect(page.getByRole('cell', { name: '781' })).toBeVisible();
  await expect(page.getByText('Dotaz dokončen')).not.toBeVisible();
});

test('F9 scrolls to the last success and clears skipped marks', async ({
  page,
}) => {
  const editor = await open(page);
  const sql = 'SELECT 1;\nSELECT invalid;\n' + '\n'.repeat(60) + 'SELECT 2;';
  await editor.fill(sql);
  await caret(editor, sql.length);
  await editor.press('F8');
  await expect(page.locator('.statement-mark.succeeded')).toHaveCount(1);
  await caret(editor, 0);
  await editor.press('F9');
  await expect(page.locator('.statement-mark.failed')).toHaveCount(1);
  await expect(page.locator('.statement-mark.succeeded')).toHaveCount(1);
  await expect(page.locator('.statement-mark.succeeded')).toBeInViewport();
  await caret(editor, 0);
  await page.getByRole('switch', { name: 'Zastavit při chybě' }).uncheck();
  await editor.press('F9');
  await expect(page.locator('.statement-mark.succeeded')).toHaveCount(2);
  await expect(page.locator('.statement-mark').last()).toBeInViewport();
  expect(await editor.evaluate((el) => el.selectionStart)).toBe(sql.length);
});

test(
  'cancelled scripts ignore a late response and ' +
    'never start the next ' +
    'statement',
  async ({ page }) => {
    const editor = await open(page),
      sent = [];
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    await page.route('**/api/sessions/*/query', async (route) => {
      sent.push(route.request().postDataJSON().sql);
      await gate;
      await route.fulfill({
        json: {
          columns: [{ name: 'marker', type: 'INTEGER' }],
          rows: [[761]],
          rowCount: 1,
          duration: 1,
          truncated: false,
        },
      });
    });
    await editor.fill('SELECT 761 AS marker;\nSELECT 762 AS marker;');
    await caret(editor, 0);
    await editor.press('F9');
    await expect(page.locator('.run-button')).toContainText('Příkaz 1 / 2');
    await editor.press('F9');
    expect(sent.length).toBe(1);
    await page
      .getByRole('button', { name: 'Ukončit připojení', exact: true })
      .click();
    await expect(page.locator('.statusbar')).toContainText('Bez připojení');
    const response = page.waitForResponse((response) =>
      /\/sessions\/[^/]+\/query$/.test(response.url()),
    );
    release();
    await (await response).finished();
    await page.request.get('/api/health');
    await expect(
      page.getByRole('cell', { name: '761', exact: true }),
    ).toHaveCount(0);
    expect(sent).toEqual(['SELECT 761 AS marker;']);
    await expect(page.locator('.run-button')).toBeEnabled();
  },
);

test('disconnected runs require consent and preserve the SQL range', async ({
  page,
}) => {
  const editor = await open(page);
  const disconnect = page.locator('.worksheet-disconnect');
  const dialog = page.getByRole('dialog');
  const yes = dialog.getByRole('button', { name: 'Ano' });
  const sent = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/connect')) sent.push('connect');
    if (request.url().endsWith('/query')) sent.push(request.postDataJSON().sql);
  });
  const sql = 'SELECT 811;\nSELECT 812;\nSELECT 813;';
  await editor.fill(sql);
  await expect(disconnect).toHaveText('');
  await expect(disconnect.locator('svg')).toBeVisible();
  await disconnect.click();
  const reconnect = page.locator('.worksheet-connect');
  await expect(reconnect).toHaveText('');
  await expect(reconnect.locator('svg')).toBeVisible();
  await caret(editor, sql.indexOf('812'));
  expect(await editor.evaluate((el) => el.selectionStart)).toBe(
    sql.indexOf('812'),
  );
  await editor.press('F9');
  await expect(dialog).toContainText('Demo');
  await expect(yes).toBeFocused();
  await dialog.screenshot({ path: 'test-results/run-dialog.png' });
  const no = dialog.getByRole('button', { name: 'Ne', exact: true });
  await page.keyboard.press('ArrowLeft');
  await expect(no).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(yes).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(editor).toHaveValue(sql);
  expect(await editor.evaluate((el) => el.selectionStart)).toBe(
    sql.indexOf('812'),
  );
  await expect(editor).toBeFocused();
  await expect(page.locator('.worksheet-binding')).toContainText('Odpojeno');
  expect(sent).toEqual([]);
  await editor.press('F9');
  await expect(yes).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('cell', { name: '813' })).toBeVisible();
  expect(sent.splice(0)).toEqual(['connect', 'SELECT 812;', 'SELECT 813;']);
  await disconnect.click();
  await caret(editor, sql.indexOf('812'));
  await editor.press('F8');
  await yes.click();
  await expect(page.getByRole('cell', { name: '812' })).toBeVisible();
  expect(sent.splice(0)).toEqual(['connect', 'SELECT 812;']);
  await disconnect.click();
  await caret(editor, 0, sql.indexOf('\n'));
  await editor.press('Control+Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect
    .poll(() => editor.evaluate((el) => el.selectionEnd))
    .toBe(sql.indexOf('\n'));
  expect(sent).toEqual([]);
  await page.locator('.run-button').click();
  await yes.click();
  await expect(page.getByRole('cell', { name: '811' })).toBeVisible();
  expect(sent).toEqual(['connect', 'SELECT 811;']);
});

test('automatic reconnect runs only the requested SQL on the bound DB', async ({
  page,
}) => {
  const editor = await open(page);
  const path = '/api/settings/autoConnectOnRun';
  const settings = await (await page.request.get('/api/settings')).json();
  const button = page.locator('.activity-bottom').getByRole('button', {
    name: 'Nastavení',
    exact: true,
  });
  const dialog = page.locator('.app-settings');
  const auto = dialog.getByRole('switch', { name: /automaticky připojit/ });
  try {
    await button.click();
    await dialog.getByRole('button', { name: 'SQL editor' }).click();
    await expect(auto).not.toBeChecked();
    await auto.click();
    await expect(auto).toBeEnabled();
    await expect(auto).toBeChecked();
    await dialog.screenshot({ path: 'test-results/auto-connect.png' });
    await dialog.getByRole('button', { name: 'Uložit změny' }).click();
    await expect(dialog).not.toBeVisible();
    await page.reload();
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    const sent = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/connect'))
        sent.push(request.url().split('/').at(-2));
      if (request.url().endsWith('/query'))
        sent.push(request.postDataJSON().sql);
    });
    const sql = 'SELECT 811;\nSELECT 812;\nSELECT 813;';
    await editor.fill(sql);
    const disconnect = page.locator('.worksheet-disconnect');
    const cell = (name) => page.getByRole('cell', { name, exact: true });
    await disconnect.click();
    await caret(editor, sql.indexOf('812'));
    await editor.press('F9');
    await expect(cell('813')).toBeVisible();
    expect(sent.splice(0)).toEqual([
      'demo-sqlite',
      'SELECT 812;',
      'SELECT 813;',
    ]);
    await disconnect.click();
    await caret(editor, sql.indexOf('812'));
    await editor.press('F8');
    await expect(cell('812')).toBeVisible();
    expect(sent.splice(0)).toEqual(['demo-sqlite', 'SELECT 812;']);
    await disconnect.click();
    await caret(editor, 0, sql.indexOf('\n'));
    await editor.press('Control+Enter');
    await expect(cell('811')).toBeVisible();
    expect(sent.splice(0)).toEqual(['demo-sqlite', 'SELECT 811;']);
    await disconnect.click();
    await button.click();
    await dialog.getByRole('button', { name: 'SQL editor' }).click();
    await auto.click();
    await dialog.getByRole('button', { name: 'Uložit změny' }).click();
    await page.locator('.run-button').click();
    await expect(page.locator('#run-connect-title')).toBeVisible();
    await page.keyboard.press('Escape');
    expect(sent).toEqual([]);
  } finally {
    await page.request.put(path, {
      data: { value: settings.autoConnectOnRun },
    });
  }
});

async function enableAutoConnect(page) {
  await page.route('**/api/settings', (route) =>
    route.fulfill({ json: { autoConnectOnRun: true, showLineNumbers: true } }),
  );
}

test('auto-connect still requires missing credentials', async ({ page }) => {
  const profile = {
    id: 'test-login',
    name: 'Test login',
    type: 'postgres',
    username: 'reader',
    host: 'db.test',
    port: 5432,
    database: 'test',
    readOnly: true,
  };
  const tab = createWorksheet(1, 'SELECT 1;');
  bindWorksheet(tab, profile);
  await enableAutoConnect(page);
  await page.route('**/api/connections', (route) =>
    route.fulfill({ json: [profile] }),
  );
  await page.addInitScript((tab) => {
    localStorage.setItem('sqldb-tabs', JSON.stringify([tab]));
  }, tab);
  const requests = [];
  page.on('request', (request) => {
    if (/\/(connect|query)$/.test(request.url())) requests.push(request.url());
  });
  await page.goto('/');
  await expect(page.locator('.run-button')).toBeEnabled();
  await page.locator('.run-button').click();
  await expect(
    page.locator('.password-modal input[type=password]'),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(requests).toEqual([]);
});

test('a failed connection never queues SQL for a later login', async ({
  page,
}) => {
  const editor = await open(page);
  const sent = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/query')) sent.push(request.postDataJSON().sql);
  });
  await page.locator('.worksheet-disconnect').click();
  await editor.fill('SELECT 835;');
  await page.route(
    '**/connections/demo-sqlite/connect',
    (route) =>
      route.fulfill({ status: 400, json: { error: 'Test login failed' } }),
    { times: 1 },
  );
  await editor.press('Control+Enter');
  await page.getByRole('button', { name: 'Ano', exact: true }).click();
  await expect(page.getByText('Test login failed').first()).toBeVisible();
  await page.locator('.worksheet-binding button').click();
  await expect(page.locator('.worksheet-disconnect')).toBeEnabled();
  expect(sent).toEqual([]);
});

test('a worksheet without a database asks for a saved profile', async ({
  page,
}) => {
  await enableAutoConnect(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'sqldb-tabs',
      JSON.stringify([{ sql: 'SELECT 821;' }]),
    );
  });
  await page.goto('/');
  const editor = page.locator('.code-input');
  await expect(page.locator('.run-button')).toBeEnabled();
  await editor.press('Control+Enter');
  const dialog = page.getByRole('dialog');
  const yes = dialog.getByRole('button', { name: 'Ano' });
  await expect(yes).toBeDisabled();
  await expect(dialog.getByRole('combobox')).toBeFocused();
  await dialog.getByRole('combobox').selectOption('demo-sqlite');
  await expect(yes).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('cell', { name: '821' })).toBeVisible();
  await expect(page.locator('.worksheet-binding')).toContainText('Demo');
});
