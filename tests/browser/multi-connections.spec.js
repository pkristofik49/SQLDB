import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from './fixtures';

async function setup(page) {
  const directory = mkdtempSync(join(tmpdir(), 'sqldb-multi-'));
  const profiles = [];
  for (const name of ['ALPHA', 'BETA']) {
    const filename = join(directory, `${name}.sqlite`);
    const database = new DatabaseSync(filename);
    database.exec(
      `CREATE TABLE marker(name TEXT);` +
        `INSERT INTO marker VALUES ('${name}');` +
        `CREATE TABLE only_${name.toLowerCase()}(id INTEGER);`,
    );
    database.close();
    const response = await page.request.post('/api/connections', {
      data: { name, type: 'sqlite', filename, readOnly: true },
    });
    expect(response.ok()).toBeTruthy();
    profiles.push(await response.json());
  }
  await page.goto('/');
  await expect(page.locator('.data-grid tbody tr').first()).toBeVisible();
  return {
    profiles,
    async cleanup() {
      for (const profile of profiles)
        await page.request.delete(`/api/connections/${profile.id}`, {
          data: {},
        });
      rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

async function connect(page, name, table = name) {
  const response = page.waitForResponse(
    (item) =>
      item.url().endsWith('/connect') && item.request().method() === 'POST',
  );
  await page.locator('.connection-select').filter({ hasText: name }).dblclick();
  const { sessionId } = await (await response).json();
  await expect(page.locator('.worksheet-binding')).toContainText(name);
  await expect(
    page.locator('.database-tree').getByRole('button', {
      name: `only_${table.toLowerCase()}`,
      exact: true,
    }),
  ).toBeVisible();
  return sessionId;
}

async function selectTab(page, name) {
  await page.locator('.connection-tab').filter({ hasText: name }).click();
  await expect(page.locator('.worksheet-binding')).toContainText(name);
}

async function run(page, sql = 'SELECT name FROM marker;') {
  const editor = page.getByRole('textbox', { name: 'SQL editor', exact: true });
  await editor.fill(sql);
  await editor.press('Control+Enter');
}

function value(page, name) {
  return page.getByRole('cell', { name, exact: true });
}

test('project tabs isolate SQL and object tabs on a shared session', async ({
  page,
}) => {
  const workspace = await setup(page);
  const projects = [
    { id: 'a', name: 'Fakturace', connectionIds: ['demo-sqlite'] },
    { id: 'b', name: 'Sklad', connectionIds: ['demo-sqlite'] },
    { id: 'c', name: 'Import', connectionIds: [] },
  ];
  projects[0].connectionIds.push(workspace.profiles[0].id);
  await page.route('**/api/projects', (route) =>
    route.fulfill({ json: projects }),
  );
  const project = (name) =>
    page.locator('.project-tabs').getByRole('tab', { name });
  const doc = (name) => page.locator('.query-tabs').getByRole('tab', { name });
  const editor = page.getByRole('textbox', { name: 'SQL editor' });
  const detail = page.locator('.definition-view pre');
  let release;
  const loads = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/details')) loads.push(request.postDataJSON());
  });
  try {
    await page.reload();
    await expect(value(page, 'Anna Nováková')).toBeVisible();
    await expect(project('Bez projektu')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await project('Fakturace').click();
    await expect(page.locator('.connection-tab')).toHaveCount(2);
    await expect(editor).toHaveValue('');
    await run(page, "SELECT 'First' AS result;");
    await expect(value(page, 'First')).toBeVisible();
    await page.locator('.new-tab-button').click();
    await editor.fill('SELECT 2;');
    await editor.evaluate((field) => field.setSelectionRange(2, 5));
    await page
      .getByRole('button', { name: 'customers', exact: true })
      .dblclick();
    await page.getByRole('button', { name: 'Definice', exact: true }).click();
    await expect(detail).toContainText('CREATE TABLE customers');
    await page
      .getByRole('button', { name: 'customer_orders', exact: true })
      .dblclick();
    await expect(page.locator('.structure-table')).toBeVisible();
    await doc('customers').click();
    await expect(detail).toContainText('CREATE TABLE customers');
    await expect(page.locator('.query-tab')).toHaveCount(4);
    await page.screenshot({ path: 'test-results/project-workspace.png' });
    await selectTab(page, 'ALPHA');
    await expect(page.locator('.query-tab')).toHaveCount(1);
    await editor.fill('SELECT 3;');
    await page.locator('.connection-tab').filter({ hasText: 'Demo' }).click();
    await expect(detail).toContainText('CREATE TABLE customers');
    await project('Sklad').click();
    await expect(page.locator('.connection-tab')).toHaveCount(1);
    await expect(editor).toHaveValue('');
    await editor.fill('SELECT 4;');
    await project('Fakturace').click();
    await expect(detail).toContainText('CREATE TABLE customers');
    expect(loads).toHaveLength(3);
    await doc('customers').press('ArrowLeft');
    await expect(editor).toHaveValue('SELECT 2;');
    await expect(editor).toHaveJSProperty('selectionStart', 2);
    await expect(editor).toHaveJSProperty('selectionEnd', 5);
    await doc(/sqleditor_/)
      .first()
      .click();
    await expect(value(page, 'First')).toBeVisible();
    await project('Import').click();
    await expect(page.locator('.query-tab')).toHaveCount(0);
    await expect(
      page.getByText('Tento projekt zatím nemá žádné připojení.'),
    ).toBeVisible();
    await project('Bez projektu').click();
    await expect(value(page, 'Anna Nováková')).toBeVisible();
    await project('Sklad').click();
    // Keep the startup reconnect pending while switching projects.
    const pending = new Promise((resolve) => (release = resolve));
    const demo = '**/connections/demo-sqlite/connect';
    await page.route(
      demo,
      async (route) => {
        await pending;
        await route.continue();
      },
      { times: 1 },
    );
    const started = page.waitForRequest(demo);
    await page.reload();
    await started;
    await expect(project('Sklad')).toHaveAttribute('aria-selected', 'true');
    await expect(editor).toHaveValue('SELECT 4;');
    await project('Fakturace').click();
    await expect(page.locator('.query-tab')).toHaveCount(2);
    await expect(editor).toHaveValue("SELECT 'First' AS result;");
    await selectTab(page, 'ALPHA');
    await expect(editor).toHaveValue('SELECT 3;');
    release();
    await expect(page.locator('.connection-tab .live-dot')).toHaveCount(1);
    await expect(editor).toHaveValue('SELECT 3;');
    projects.splice(0, 1);
    await page.reload();
    await expect(project('Bez projektu')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(editor).toHaveValue('SELECT 3;');
  } finally {
    release?.();
    await workspace.cleanup();
  }
});

test('activity stays visible on an unbound worksheet', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sqldb-tabs', JSON.stringify([{ sql: 'SELECT 9;' }]));
  });
  await page.goto('/');
  const bar = page.locator('.query-activity:visible');
  await expect(bar).toBeDisabled();
  const demo = page.locator('[data-database-id]').filter({ hasText: 'Demo' });
  await demo.locator('.database-connect').click();
  await expect(bar.locator('code')).toContainText('sqlite_schema');
  await expect(bar.locator('.query-activity-connection')).toContainText('Demo');
  await expect(page.locator('.worksheet-binding strong')).toHaveCount(0);
  await demo.locator('.database-disconnect').click();
  await expect(bar).toBeInViewport();
  await bar.click();
  await expect(page.getByRole('dialog').locator('tbody')).toContainText(
    'sqlite_schema',
  );
});

test('activity follows a view refresh on another connection', async ({
  page,
}) => {
  const workspace = await setup(page);
  try {
    const picker = page.getByRole('combobox', {
      name: 'Databáze v průzkumníku',
    });
    const demo = await picker.inputValue();
    await connect(page, 'ALPHA');
    await run(page);
    await expect(value(page, 'ALPHA')).toBeVisible();
    const bar = page.locator('.query-activity:visible');
    await expect(bar.locator('code')).toContainText('FROM marker');
    await picker.selectOption(demo);
    await page
      .getByRole('button', {
        name: 'Obnovit Pohledy ve schématu main',
        exact: true,
      })
      .click();
    await expect(bar.locator('code')).toContainText('upper(type)=?');
    await expect(bar.locator('.query-activity-source')).toHaveText(
      'Interní SQL',
    );
    await expect(bar.locator('.query-activity-connection')).toContainText(
      'Demo',
    );
    await expect(page.locator('.worksheet-binding')).toContainText('ALPHA');
    await bar.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.activity-history-heading')).toContainText(
      'Demo',
    );
    const connection = dialog.locator('tr.selected .activity-connection');
    await expect(connection).toContainText('Demo');
    await expect(
      dialog.locator('.activity-detail-bindings').first(),
    ).toContainText('VIEW');
    await page.keyboard.press('Escape');
    await run(page, 'SELECT 42 FROM marker;');
    await expect(bar.locator('code')).toContainText('SELECT 42 FROM marker');
    await expect(bar.locator('.query-activity-connection')).toHaveCount(0);
    await bar.click();
    await expect(connection).toContainText('ALPHA');
    await page.keyboard.press('Escape');
  } finally {
    await workspace.cleanup();
  }
});

test('refresh reads only one group and keeps the tree open', async ({
  page,
}) => {
  const workspace = await setup(page);
  try {
    const session = await connect(page, 'ALPHA');
    const tree = page.locator('.database-tree');
    const button = (name) => tree.getByRole('button', { name, exact: true });
    const refresh = button('Obnovit Tabulky ve schématu main');
    await expect(button('Tabulky 2')).toBeVisible();
    const database = new DatabaseSync(workspace.profiles[0].filename);
    try {
      database.exec(
        'CREATE TABLE extra(id INTEGER); CREATE VIEW v AS SELECT 1;',
      );
    } finally {
      database.close();
    }
    const request = page.waitForResponse((response) =>
      response
        .url()
        .endsWith(`/sessions/${session}/objects?schema=main&type=TABLE`),
    );
    await refresh.click();
    const rows = await (await request).json();
    expect(rows).toHaveLength(3);
    await expect(button('Tabulky 3')).toHaveAttribute('aria-expanded', 'true');
    await expect(button('extra')).toBeVisible();
    await expect(button('v')).toHaveCount(0);
    await button('Tabulky 3').click();
    await refresh.focus();
    await refresh.press('Enter');
    await expect(refresh).toBeEnabled();
    await expect(button('Tabulky 3')).toHaveAttribute('aria-expanded', 'false');
  } finally {
    await workspace.cleanup();
  }
});

test('full export stays bound when another database runs SQL', async ({
  page,
}) => {
  const workspace = await setup(page);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  try {
    const alpha = await connect(page, 'ALPHA');
    await run(
      page,
      'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT ' +
        'i+1 FROM n WHERE i<1205) SELECT name, i FROM marker, n',
    );
    await expect(page.locator('.result-info strong')).toHaveText('1\u00a0000');
    await connect(page, 'BETA');
    await run(page);
    await expect(value(page, 'BETA')).toBeVisible();
    await selectTab(page, 'ALPHA');
    let entered;
    const pending = new Promise((resolve) => {
      entered = resolve;
    });
    await page.route(`**/sessions/${alpha}/export`, async (route) => {
      entered();
      await gate;
      await route.continue();
    });
    await page.locator('.export-format').selectOption('json');
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportovat', exact: true }).click();
    await pending;
    await selectTab(page, 'BETA');
    await run(page);
    await expect(value(page, 'BETA')).toBeVisible();
    release();
    const file = await readFile(await (await downloaded).path());
    const result = JSON.parse(file.toString('utf8'));
    expect(result.rows).toHaveLength(1205);
    expect(result.rows.every((row) => row[0] === 'ALPHA')).toBe(true);
    await expect(value(page, 'BETA')).toBeVisible();
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
    await workspace.cleanup();
  }
});

test('seven live connections do not exhaust browser HTTP streams', async ({
  page,
}) => {
  const workspace = await setup(page);
  const extras = ['GAMMA', 'DELTA', 'EPSILON', 'ZETA'];
  try {
    for (const name of extras) {
      const response = await page.request.post('/api/connections', {
        data: { ...workspace.profiles[0], name },
      });
      expect(response.ok()).toBeTruthy();
      workspace.profiles.push(await response.json());
    }
    await page.reload();
    await expect(page.locator('.data-grid tbody tr').first()).toBeVisible();
    await connect(page, 'ALPHA');
    await connect(page, 'BETA');
    for (const name of extras) {
      await connect(page, name, 'ALPHA');
      await run(page);
      await expect(value(page, 'ALPHA')).toBeVisible();
    }
    await expect(page.locator('.connection-select .live-dot')).toHaveCount(7);
    await selectTab(page, 'BETA');
    await run(page);
    await expect(value(page, 'BETA')).toBeVisible();
    await expect(page.locator('.query-activity:visible')).toContainText(
      'SELECT name FROM marker',
    );
  } finally {
    await workspace.cleanup();
  }
});

test('cancelling one database leaves the other connection usable', async ({
  page,
}) => {
  const workspace = await setup(page);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const sent = [];
  try {
    const alpha = await connect(page, 'ALPHA');
    await connect(page, 'BETA');
    await selectTab(page, 'ALPHA');
    await page.route(`**/sessions/${alpha}/query`, async (route) => {
      sent.push(route.request().postDataJSON().sql);
      await gate;
      await route.fulfill({
        json: {
          columns: [{ name: 'name', type: 'TEXT' }],
          rows: [['ALPHA']],
          rowCount: 1,
          duration: 1,
          truncated: false,
        },
      });
    });
    const editor = page.getByRole('textbox', { name: 'SQL editor' });
    await editor.fill('SELECT name FROM marker;\nSELECT 2;');
    await editor.evaluate((element) => element.setSelectionRange(0, 0));
    await editor.press('F9');
    await expect.poll(() => sent.length).toBe(1);
    await selectTab(page, 'BETA');
    await run(page);
    await expect(value(page, 'BETA')).toBeVisible();
    await selectTab(page, 'ALPHA');
    await page
      .getByRole('button', {
        name: 'Ukončit připojení',
        exact: true,
      })
      .click();
    const response = page.waitForResponse((item) =>
      item.url().endsWith(`/sessions/${alpha}/query`),
    );
    release();
    await (await response).finished();
    await expect(page.locator('.run-button')).toBeEnabled();
    await expect(value(page, 'ALPHA')).toHaveCount(0);
    expect(sent).toEqual(['SELECT name FROM marker;']);
    await selectTab(page, 'BETA');
    await run(page);
    await expect(value(page, 'BETA')).toBeVisible();
    await expect(page.locator('.connection-select .live-dot')).toHaveCount(2);
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
    await workspace.cleanup();
  }
});

test('UUID drafts keep the original project and connection', async ({
  page,
}) => {
  const workspace = await setup(page);
  try {
    const [alpha] = workspace.profiles;
    const user = randomUUID();
    const project = randomUUID();
    await page.route('**/api/legacy-ids', (route) =>
      route.fulfill({
        json: [
          { entity: 'connections', old_id: user, new_id: Number(alpha.id) },
          { entity: 'projects', old_id: project, new_id: 7 },
        ],
      }),
    );
    await page.route('**/api/projects', (route) =>
      route.fulfill({
        json: [{ id: '7', name: 'Migrated', connectionIds: [alpha.id] }],
      }),
    );
    await connect(page, 'ALPHA');
    await page.locator('.code-input').fill('SELECT 42;');
    // Finish the first save before simulating an older browser index.
    await expect(
      page.locator('.query-tab.active .unsaved-dot'),
    ).toHaveAttribute('title', /Uloženo v .*\.sql/);
    await page.evaluate(
      ({ user, project, id }) => {
        const tab = JSON.parse(localStorage.getItem('sqldb-tabs')).find(
          (item) => item.connectionId === id,
        );
        tab.connectionId = user;
        tab.projectId = project;
        localStorage.setItem('sqldb-tabs', JSON.stringify([tab]));
        localStorage.setItem('sqldb-current-tab', '0');
      },
      { user, project, id: alpha.id },
    );
    await page.reload();
    await expect(page.locator('.project-tabs [aria-selected=true]')).toHaveText(
      'Migrated',
    );
    await expect(page.locator('.worksheet-binding')).toContainText('ALPHA');
    await expect(page.locator('.code-input')).toHaveValue('SELECT 42;');
    await expect(page.locator('.run-button')).toBeEnabled();
  } finally {
    await workspace.cleanup();
  }
});

test('editing a profile target cannot redirect restored SQL', async ({
  page,
}) => {
  const workspace = await setup(page);
  try {
    await connect(page, 'ALPHA');
    await run(page);
    await expect(value(page, 'ALPHA')).toBeVisible();
    const [alpha, beta] = workspace.profiles;
    const changed = await page.request.put(`/api/connections/${alpha.id}`, {
      data: { ...alpha, filename: beta.filename },
    });
    expect(changed.ok()).toBeTruthy();
    await page.reload();
    await expect(page.locator('.worksheet-binding')).toContainText('ALPHA');
    await expect(page.locator('.run-button')).toBeDisabled();
    await page
      .locator('.connection-select')
      .filter({ hasText: 'ALPHA' })
      .dblclick();
    await expect(page.getByRole('textbox', { name: 'SQL editor' })).toHaveValue(
      '',
    );
    await expect(
      page.locator('.connection-tab').filter({ hasText: 'ALPHA' }),
    ).toHaveCount(2);
    await run(page);
    await expect(value(page, 'BETA')).toBeVisible();
    await page
      .locator('.connection-tab')
      .filter({ hasText: 'ALPHA' })
      .first()
      .click();
    await expect(page.locator('.run-button')).toBeDisabled();
    await expect(page.getByRole('textbox', { name: 'SQL editor' })).toHaveValue(
      'SELECT name FROM marker;',
    );
  } finally {
    await workspace.cleanup();
  }
});

test('multiple databases retain routing and restored bindings', async ({
  page,
}) => {
  const workspace = await setup(page);
  try {
    const alpha = await connect(page, 'ALPHA');
    await run(page);
    await expect(value(page, 'ALPHA')).toBeVisible();
    const beta = await connect(page, 'BETA');
    await run(page);
    await expect(value(page, 'BETA')).toBeVisible();
    await expect(page.locator('.connection-select .live-dot')).toHaveCount(3);
    await selectTab(page, 'ALPHA');
    await expect(value(page, 'ALPHA')).toBeVisible();
    const request = page.waitForRequest((item) =>
      item.url().endsWith(`/sessions/${alpha}/query`),
    );
    await run(page);
    await request;
    await expect(value(page, 'ALPHA')).toBeVisible();
    await selectTab(page, 'BETA');
    const removed = page.waitForRequest(
      (item) =>
        item.method() === 'DELETE' && item.url().endsWith(`/sessions/${beta}`),
    );
    await page
      .locator('.worksheet-binding')
      .getByRole('button', {
        name: 'Odpojit databázi',
        exact: true,
      })
      .click();
    await removed;
    await expect(page.locator('.worksheet-binding')).toContainText('BETA');
    await expect(page.locator('.run-button')).toBeEnabled();
    await selectTab(page, 'ALPHA');
    await run(page);
    await expect(value(page, 'ALPHA')).toBeVisible();
    await page.reload();
    await expect(page.locator('.worksheet-binding')).toContainText('ALPHA');
    await expect(page.locator('.run-button')).toBeEnabled();
    await expect(
      page.getByRole('textbox', { name: 'SQL editor', exact: true }),
    ).toHaveValue('SELECT name FROM marker;');
    await connect(page, 'ALPHA');
    await run(page);
    await expect(value(page, 'ALPHA')).toBeVisible();
    await selectTab(page, 'BETA');
    await expect(page.locator('.run-button')).toBeEnabled();
  } finally {
    await workspace.cleanup();
  }
});

test('a background query cannot overwrite another database worksheet', async ({
  page,
}) => {
  const workspace = await setup(page);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  try {
    const alpha = await connect(page, 'ALPHA');
    await connect(page, 'BETA');
    await selectTab(page, 'ALPHA');
    let entered;
    const pending = new Promise((resolve) => {
      entered = resolve;
    });
    await page.route(`**/sessions/${alpha}/query`, async (route) => {
      entered();
      await gate;
      await route.continue();
    });
    await run(page);
    await pending;
    await selectTab(page, 'BETA');
    await run(page);
    await expect(value(page, 'BETA')).toBeVisible();
    release();
    await expect(page.locator('.query-tab .spinning')).toHaveCount(0);
    await expect(value(page, 'BETA')).toBeVisible();
    await selectTab(page, 'ALPHA');
    await expect(value(page, 'ALPHA')).toBeVisible();
    await expect(page.locator('.connection-select .live-dot')).toHaveCount(3);
  } finally {
    release();
    await page.unrouteAll({ behavior: 'wait' });
    await workspace.cleanup();
  }
});
