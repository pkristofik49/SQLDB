import { execFile } from 'node:child_process';
import { readdir, realpath } from 'node:fs/promises';
import { promisify } from 'node:util';
import { hierarchyError } from './connection-hierarchy.js';
import { checkDirectory } from './project-directory.js';

const git = promisify(execFile);
const cloning = new Set();

export function checkGitUrl(value) {
  const scp = /^[\w][\w.-]*@[\w][\w.-]*:[^/].+$/;
  const url = URL.parse(value);
  const remote =
    /^(https?|ssh):\/\//i.test(value) &&
    url?.hostname &&
    !url.hostname.startsWith('-') &&
    url.pathname.length > 1 &&
    !url.password &&
    (!url.username ||
      (url.protocol === 'ssh:' && /^[\w][\w.-]*$/.test(url.username)));
  if (
    !value ||
    /[\s\\?#\x00-\x1f]/.test(value) ||
    (!remote && !scp.test(value))
  )
    throw hierarchyError('projects.invalidGitUrl');
  return value;
}

export async function cloneRepository(project, expected) {
  const { gitUrl, gitDirectory } = project;
  if (expected?.gitUrl !== gitUrl || expected?.gitDirectory !== gitDirectory)
    throw hierarchyError('projects.gitChanged', 409);
  checkGitUrl(gitUrl);
  const target = await realpath(checkDirectory(gitDirectory));
  if (cloning.has(target)) throw hierarchyError('projects.gitBusy', 409);
  cloning.add(target);
  try {
    if ((await readdir(target)).length)
      throw hierarchyError('projects.gitNotEmpty', 409);
    try {
      await git('git', ['clone', '--quiet', '--', gitUrl, target], {
        windowsHide: true,
        timeout: 10 * 60 * 1000,
        env: {
          ...process.env,
          GIT_ALLOW_PROTOCOL: 'https:http:ssh',
          GIT_TERMINAL_PROMPT: '0',
          GCM_INTERACTIVE: 'never',
          GIT_SSH_COMMAND: 'ssh -o BatchMode=yes',
        },
      });
    } catch (error) {
      // Git diagnostics may contain credentials. Never forward them to the UI.
      if (error.code === 'ENOENT') throw hierarchyError('projects.gitMissing');
      if (error.killed) throw hierarchyError('projects.gitTimeout');
      throw hierarchyError('projects.gitFailed');
    }
    return { ok: true };
  } finally {
    cloning.delete(target);
  }
}
