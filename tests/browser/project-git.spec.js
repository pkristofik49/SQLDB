import { test, expect } from './fixtures';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import express from 'express';

test('clone a saved project into the chosen empty folder', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'sqldb git '));
  const source = join(root, 'source');
  const target = join(root, 'Složka & SQL');
  const app = express();
  const server = app.listen(0, '127.0.0.1');
  let project;
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    mkdirSync(source);
    mkdirSync(target);
    const git = (...args) =>
      execFileSync('git', args, { cwd: source, windowsHide: true });
    git('init', '--quiet', '-b', 'dev');
    writeFileSync(join(source, 'example.sql'), 'select 1;');
    git('add', 'example.sql');
    git(
      '-c',
      'user.name=SQLDB',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--no-gpg-sign',
      '-qm',
      'demo',
    );
    git('branch', 'feature/ABC-123');
    git('branch', 'hotfix/ABC-123');
    git('branch', 'hotfix/ABC-789');
    git('branch', 'ABC-456');
    git('branch', 'feature/ABC-456');
    git('update-server-info');
    app.use('/demo.git', express.static(join(source, '.git')));
    const url = 'http://127.0.0.1:' + server.address().port + '/demo.git';
    const button = (name) => page.getByRole('button', { name, exact: true });
    const name = 'Git ' + Date.now();
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await button('Nový projekt').click();
    await page.getByLabel('Název projektu').fill(name);
    const remote = page.getByLabel('Odkaz na Git');
    await remote.fill('ssh://git@git.test:7999/team/app.git');
    writeFileSync(join(root, 'test_key'), 'fixture');
    await button('Vybrat klíč').click();
    const picker = page.locator('.directory-picker');
    await picker.getByRole('textbox').fill(root);
    await button('Přejít').click();
    await button('test_key').click();
    const key = page.locator('#git-key');
    await expect(key).toHaveValue(join(root, 'test_key'));
    await key.fill(join(root, 'missing.PPK'));
    await expect(page.getByText(/PuTTY.*Plink/)).toBeVisible();
    await button('Otestovat přístup').click();
    const modal = page.locator('.project-modal');
    await expect(modal.getByRole('alert')).toContainText('oprávnění ke čtení');
    await expect(modal.getByRole('alert')).not.toContainText('.pub');
    await remote.fill(url);
    await expect(key).toHaveCount(0);
    await button('Otestovat přístup').click();
    await expect(modal.getByRole('status')).toContainText('pro čtení');
    await page.getByLabel('Místní složka').fill(root);
    await button('Vybrat cíl').click();
    await button('Složka & SQL').click();
    await button('Vybrat tuto složku').click();
    await expect(page.locator('#git-directory')).toHaveValue(target);
    await expect(page.locator('#project-directory')).toHaveValue(root);
    await page.locator('.project-modal').screenshot({
      path: 'test-results/git-project.png',
    });
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/projects') && r.status() === 201,
    );
    await button('Uložit projekt').click();
    project = await (await saved).json();
    expect(project.gitKey).toBe('');
    expect(readdirSync(target)).toEqual([]);
    const pane = page.locator('.project-git');
    await expect(pane.getByRole('link')).toHaveAttribute('href', url);
    await button('Klonovat').click();
    await page.locator('.action-dialog .primary').click();
    await expect(pane.getByRole('status')).toContainText('naklonován');
    const file = join(target, 'example.sql');
    expect(readFileSync(file, 'utf8')).toBe('select 1;');
    writeFileSync(file, 'local change');
    await page.reload();
    await button(name).click();
    await expect(pane.getByText('dev', { exact: true })).toBeVisible();
    const path = '/api/projects/' + project.id;
    const repeat = await page.request.post(path + '/clone', { data: project });
    expect(repeat.status()).toBe(409);
    expect(readFileSync(file, 'utf8')).toBe('local change');
    await button('Upravit projekt ' + name).click();
    await expect(page.getByLabel('Odkaz na Git')).toHaveValue(url);
    await expect(page.locator('#git-directory')).toHaveValue(target);
    await page.getByLabel('Název patche').fill('ABC-123');
    await button('Uložit projekt').click();
    await button('Přepnout větev').click();
    await page.locator('.action-dialog .primary').click();
    await expect(pane.getByRole('status')).toContainText('aktivní');
    await expect(pane.getByText('feature/ABC-123')).toBeVisible();
    await expect(button('Přepnout větev')).toHaveCount(0);
    expect(readFileSync(file, 'utf8')).toBe('local change');
    let checkout = join(root, 'hotfix');
    mkdirSync(checkout);
    async function apply(patch, action) {
      const saved = await page.request.put(path, {
        data: { ...project, patch, gitDirectory: checkout },
      });
      expect(saved.ok()).toBeTruthy();
      return page.request.post(path + '/' + action, {
        data: await saved.json(),
      });
    }
    expect((await apply('missing', 'clone')).status()).toBe(404);
    expect(readdirSync(checkout)).toEqual([]);
    const fix = await apply('ABC-789', 'clone');
    expect(await fix.json()).toMatchObject({ branch: 'hotfix/ABC-789' });
    const active = await page.request.get(path + '/git-branch');
    expect(await active.json()).toMatchObject({ matches: true });
    const explicit = await apply('hotfix/ABC-123', 'git-switch');
    expect(await explicit.json()).toMatchObject({ branch: 'hotfix/ABC-123' });
    checkout = join(root, 'second');
    mkdirSync(checkout);
    const clone = await apply('ABC-456', 'clone');
    expect(await clone.json()).toMatchObject({ branch: 'ABC-456' });
    const switched = await apply('ABC-123', 'git-switch');
    expect(await switched.json()).toMatchObject({ branch: 'feature/ABC-123' });
    const back = await apply('ABC-456', 'git-switch');
    expect(await back.json()).toMatchObject({ branch: 'ABC-456' });
    git('switch', '-qc', 'hotfix/late');
    writeFileSync(join(source, 'example.sql'), 'select 2;');
    git(
      '-c',
      'user.name=SQLDB',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--no-gpg-sign',
      '-qam',
      'change',
    );
    git('update-server-info');
    const localFile = join(checkout, 'example.sql');
    writeFileSync(localFile, 'local change');
    const conflict = await apply('late', 'git-switch');
    expect(conflict.status()).toBe(409);
    expect(readFileSync(localFile, 'utf8')).toBe('local change');
    const info = await page.request.get(path + '/git-branch');
    expect(await info.json()).toMatchObject({ branch: 'ABC-456' });
    writeFileSync(localFile, 'select 1;');
    const late = await apply('late', 'git-switch');
    expect(await late.json()).toMatchObject({ branch: 'hotfix/late' });
    expect(readFileSync(localFile, 'utf8')).toBe('select 2;');
  } finally {
    server.close();
    if (project)
      await page.request.delete('/api/projects/' + project.id, { data: {} });
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
});
