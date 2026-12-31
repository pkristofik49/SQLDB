import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectFiles } from '../server/project-files.js';

test('file tree stays inside its root and previews bounded text', async (t) => {
  const parent = await mkdtemp(join(tmpdir(), 'sqldb-tree-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, 'work');
  const scripts = join(root, 'Úlohy');
  await mkdir(scripts, { recursive: true });
  await mkdir(join(root, '.git'));
  await mkdir(join(parent, 'outside'));
  await symlink(join(parent, 'outside'), join(root, 'link'), 'junction');
  await writeFile(join(scripts, 'report.sql'), 'select 1;');
  const list = await projectFiles(root, {});
  assert.deepEqual(list.entries, [{ name: 'Úlohy', folder: true }]);
  const read = (path) => projectFiles(root, { path, read: true });
  assert.deepEqual(await read('Úlohy/report.sql'), { text: 'select 1;' });
  for (const path of [
    '..',
    '../outside',
    'link',
    '/',
    'C:/',
    'a\\b',
    '.git',
    'a:b',
  ])
    await assert.rejects(projectFiles(root, { path }));
  for (const [name, data] of [
    ['key.ppk', 'private'],
    ['binary.sql', 'x\0'],
    ['large.txt', 'a'.repeat(1048577)],
  ]) {
    await writeFile(join(root, name), data);
    await assert.rejects(read(name), { status: 400 });
  }
});
