import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const directory = new URL('../data/postgres/', import.meta.url);
mkdirSync(directory, { recursive: true, mode: 0o700 });
for (const name of ['admin', 'writer', 'reader']) {
  try {
    writeFileSync(new URL(name, directory), randomBytes(24).toString('hex'), {
      flag: 'wx',
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}
