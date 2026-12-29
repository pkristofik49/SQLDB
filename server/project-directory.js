import { execFile, spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { isAbsolute, join, normalize } from 'node:path';
import { promisify } from 'node:util';
import { hierarchyError } from './connection-hierarchy.js';

const run = promisify(execFile);
const windows = process.platform === 'win32';
const systemRoot = process.env.SystemRoot || 'C:\\Windows';

export function checkDirectory(path) {
  if (
    typeof path !== 'string' ||
    !isAbsolute(path) ||
    /[\0\r\n]/.test(path) ||
    (windows && !/^[a-z]:[\\/]/i.test(path))
  )
    throw hierarchyError('projects.invalidDirectory');
  try {
    const directory = normalize(path);
    if (statSync(directory).isDirectory()) return directory;
  } catch {
    // Missing folders and inaccessible drives have the same UI recovery.
  }
  throw hierarchyError('projects.invalidDirectory');
}

// Only this fixed script is executed. No project data enters the command.
const pickerScript = [
  "$ErrorActionPreference = 'Stop'",
  'Add-Type -AssemblyName System.Windows.Forms',
  '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
  '$dialog = [System.Windows.Forms.FolderBrowserDialog]::new()',
  '$owner = [System.Windows.Forms.Form]::new()',
  'try {',
  '  $owner.TopMost = $true',
  '  $owner.ShowInTaskbar = $false',
  '  $dialog.ShowNewFolderButton = $false',
  "  if ($dialog.ShowDialog($owner) -eq 'OK') {",
  '    [Console]::Write($dialog.SelectedPath)',
  '  }',
  '} finally { $dialog.Dispose(); $owner.Dispose() }',
].join('\n');

function pickerCommand() {
  if (windows)
    return [
      join(systemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-STA', '-Command', pickerScript],
    ];
  if (process.platform === 'darwin')
    return [
      '/usr/bin/osascript',
      ['-e', 'try\nreturn POSIX path of (choose folder)\nend try'],
    ];
  return ['zenity', ['--file-selection', '--directory']];
}

export async function pickDirectory(signal) {
  const [file, args] = pickerCommand();
  try {
    const { stdout } = await run(file, args, {
      windowsHide: true,
      signal,
    });
    return stdout.replace(/\r?\n$/, '');
  } catch (error) {
    if (file === 'zenity' && error.code === 1) return '';
    throw hierarchyError('projects.pickerUnavailable');
  }
}

export function openDirectory(directory) {
  const file = windows
    ? join(systemRoot, 'explorer.exe')
    : process.platform === 'darwin'
      ? '/usr/bin/open'
      : 'xdg-open';
  return new Promise((resolve, reject) => {
    const child = spawn(file, [directory], { stdio: 'ignore' });
    child.once('error', () => reject(hierarchyError('projects.openFailed')));
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
