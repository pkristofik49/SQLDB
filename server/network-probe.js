import { execFile } from 'node:child_process';
import { createConnection } from 'node:net';
import { promisify } from 'node:util';
import { hierarchyError } from './connection-hierarchy.js';
const run = promisify(execFile);
const timeout = 5000;
function tcp({ host, port }, ms) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port });
    const timer = setTimeout(() => socket.destroy(new Error()), ms);
    socket.once('connect', () => {
      socket.destroy();
      resolve();
    });
    socket.once('error', reject);
    socket.once('close', () => clearTimeout(timer));
  });
}
export async function probe(command, args, env, addresses, execute = run) {
  try {
    await execute(command, args, { env, windowsHide: true, timeout });
    return { method: command };
  } catch (e) {
    if (e.code !== 'ENOENT') throw hierarchyError('error.probeFailed');
  }
  const targets = await addresses();
  const end = Date.now() + timeout;
  for (const target of targets) {
    const left = end - Date.now();
    if (left <= 0) break;
    try {
      await tcp(target, Math.min(left, Math.ceil(timeout / targets.length)));
      return { method: 'tcp' };
    } catch {
      // Try the next address in a TNS alias.
    }
  }
  throw hierarchyError('error.probeFailed');
}
