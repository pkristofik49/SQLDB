import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pkg from '../package.json' with { type: 'json' };

const run = promisify(execFile);
const major = pkg.version.split('.')[0];

export function formatVersion(count, revision) {
  return {
    version: `${major}.${String(count).padStart(3, '0')}`,
    commit: revision.slice(0, 7),
  };
}

export async function readVersion(cwd = process.cwd()) {
  async function git(...args) {
    const { stdout } = await run('git', args, {
      cwd,
      windowsHide: true,
      timeout: 3000,
    });
    return stdout.trim();
  }
  try {
    // Pin both parts to one revision even if a commit lands between calls.
    const revision = await git('rev-parse', '--verify', 'HEAD');
    const count = await git('rev-list', '--count', revision);
    return formatVersion(count, revision);
  } catch {
    // Distributions built from an archive may have no Git history.
    return { version: pkg.version, commit: null };
  }
}
