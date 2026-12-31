import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { hierarchyError } from './connection-hierarchy.js';
import { checkDirectory, localPath } from './project-directory.js';

const git = promisify(execFile);
const cloning = new Set();

export function checkGitUrl(value) {
  if (typeof value !== 'string' || value.length > 2048)
    throw hierarchyError('projects.invalidGitUrl');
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

export function checkGitKey(value = '') {
  if (value === '') return '';
  if (typeof value === 'string' && /\.pub$/i.test(value))
    throw hierarchyError('projects.gitPublicKey');
  try {
    const file = localPath(value);
    if (statSync(file).isFile()) {
      accessSync(file, constants.R_OK);
      return file;
    }
  } catch {
    // Do not return filesystem details to the client.
  }
  throw hierarchyError('projects.gitKeyUnreadable');
}

function plinkPath() {
  const local = join(import.meta.dirname, '..', '.tools', 'putty', 'plink.exe');
  const locations = [
    local,
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
      .filter(Boolean)
      .map((root) => join(root, 'PuTTY', 'plink.exe')),
  ];
  for (const path of locations)
    if (statSync(path, { throwIfNoEntry: false })?.isFile())
      return path.replaceAll('\\', '/');
  return 'plink';
}

export function gitFailure(error, testing, putty = false) {
  if (error.code === 'ENOENT') return 'projects.gitMissing';
  if (error.killed)
    return testing ? 'projects.gitTestTimeout' : 'projects.gitTimeout';
  const stderr = error.stderr ?? '';
  if (/send_pubkey_test: no mutual signature algorithm/i.test(stderr))
    return 'projects.gitSignatureMismatch';
  const detail = stderr.replace(/^debug\d+:.*$/gm, '');
  if (
    /REMOTE HOST IDENTIFICATION HAS CHANGED|does not match the key/i.test(
      detail,
    )
  )
    return 'projects.gitHostChanged';
  if (putty) {
    if (/plink.*not found|cannot spawn.*plink/i.test(detail))
      return 'projects.gitPlinkMissing';
    if (/host key is not cached|cannot confirm a host key/i.test(detail))
      return 'projects.gitPuttyHost';
    if (/unable to use key file|couldn.t load private key/i.test(detail))
      return 'projects.gitPuttyFormat';
    if (
      /passphrase|batch mode|refused our key|publickey|access denied/i.test(
        detail,
      )
    )
      return 'projects.gitPuttyDenied';
    if (/host does not exist/i.test(detail)) return 'projects.gitDns';
  }
  if (/host key verification failed|no .*host key is known/i.test(detail))
    return 'projects.gitHostUnknown';
  if (/bad permissions|unprotected private key/i.test(detail))
    return 'projects.gitKeyPermissions';
  if (/identity file .*not accessible/i.test(detail))
    return 'projects.gitKeyUnreadable';
  if (/load key|error in libcrypto/i.test(detail))
    return 'projects.invalidGitKey';
  if (/publickey|agent refused|too many authentication failures/i.test(detail))
    return 'projects.gitKeyDenied';
  if (/could not resolve|name or service not known/i.test(detail))
    return 'projects.gitDns';
  if (
    /connection refused|timed out|failed to connect|unreachable/i.test(detail)
  )
    return 'projects.gitNetwork';
  if (/certificate problem|certificate verify failed/i.test(detail))
    return 'projects.gitCertificate';
  if (/not found|does not exist|403|401|authentication failed/i.test(detail))
    return 'projects.gitDenied';
  if (/permission denied|unable to create|cannot mkdir/i.test(detail))
    return testing ? 'projects.gitDenied' : 'projects.gitWrite';
  return testing ? 'projects.gitTestFailed' : 'projects.gitFailed';
}

async function runGit({ gitUrl, gitKey = '' }, target = '') {
  const testing = !target;
  const key = /^https?:/i.test(gitUrl) ? '' : checkGitKey(gitKey);
  const args = testing
    ? ['ls-remote', '--quiet', '--', gitUrl, 'HEAD']
    : ['clone', '--quiet', '--', gitUrl, target];
  // Git runs this constant command in a shell. Pass the path as data only.
  // OpenSSH only reports signature negotiation failures in verbose mode.
  // Keep diagnostics inside gitFailure and return translated messages only.
  const ssh = 'ssh -v -o BatchMode=yes -o StrictHostKeyChecking=yes';
  const identity = ' -o IdentitiesOnly=yes -i "$SQLDB_SSH_KEY"';
  const putty = /\.ppk$/i.test(key);
  const plink = '"$SQLDB_PLINK" -ssh -batch -i "$SQLDB_SSH_KEY"';
  try {
    await git('git', args, {
      windowsHide: true,
      timeout: testing ? 30000 : 600000,
      env: {
        ...process.env,
        LC_ALL: 'C',
        GIT_ALLOW_PROTOCOL: 'https:http:ssh',
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'never',
        GIT_SSH_VARIANT: putty ? 'plink' : 'ssh',
        GIT_SSH_COMMAND: putty ? plink : key ? ssh + identity : ssh,
        SQLDB_PLINK: putty ? plinkPath() : '',
        SQLDB_SSH_KEY: key,
      },
    });
  } catch (error) {
    throw hierarchyError(gitFailure(error, testing, putty));
  }
  return { ok: true };
}

export function testRepository(input) {
  checkGitUrl(input?.gitUrl);
  return runGit(input);
}

export async function cloneRepository(project, expected) {
  const { gitUrl, gitDirectory } = project;
  if (
    expected?.gitUrl !== gitUrl ||
    expected?.gitDirectory !== gitDirectory ||
    (expected?.gitKey ?? '') !== (project.gitKey ?? '')
  )
    throw hierarchyError('projects.gitChanged', 409);
  checkGitUrl(gitUrl);
  const target = await realpath(checkDirectory(gitDirectory));
  if (cloning.has(target)) throw hierarchyError('projects.gitBusy', 409);
  cloning.add(target);
  try {
    if ((await readdir(target)).length)
      throw hierarchyError('projects.gitNotEmpty', 409);
    return await runGit(project, target);
  } finally {
    cloning.delete(target);
  }
}
