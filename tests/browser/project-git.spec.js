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
    git('init', '--quiet');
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
    git('update-server-info');
    app.use('/demo.git', express.static(join(source, '.git')));
    const url = 'http://127.0.0.1:' + server.address().port + '/demo.git';
    const button = (name) => page.getByRole('button', { name, exact: true });
    const name = 'Git ' + Date.now();
    await page.goto('/');
    await expect(page.getByText('Dotaz dokončen')).toBeVisible();
    await button('Nový projekt').click();
    await page.getByLabel('Název projektu').fill(name);
    await page.getByLabel('Odkaz na Git').fill(url);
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
    expect(readdirSync(target)).toEqual([]);
    const pane = page.locator('.project-git');
    await expect(pane.getByRole('link')).toHaveAttribute('href', url);
    page.once('dialog', (d) => d.accept());
    await button('Klonovat').click();
    await expect(pane.getByRole('status')).toContainText('naklonován');
    const file = join(target, 'example.sql');
    expect(readFileSync(file, 'utf8')).toBe('select 1;');
    writeFileSync(file, 'local change');
    await page.reload();
    await button(name).click();
    page.once('dialog', (d) => d.accept());
    await button('Klonovat').click();
    await expect(pane.getByRole('alert')).toContainText('není prázdná');
    expect(readFileSync(file, 'utf8')).toBe('local change');
    await button('Upravit projekt ' + name).click();
    await expect(page.getByLabel('Odkaz na Git')).toHaveValue(url);
    await expect(page.locator('#git-directory')).toHaveValue(target);
  } finally {
    server.close();
    if (project)
      await page.request.delete('/api/projects/' + project.id, { data: {} });
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
});
