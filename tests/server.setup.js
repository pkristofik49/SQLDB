import { fork } from 'node:child_process';

export default async function setup() {
  const server = fork(new URL('../server/index.js', import.meta.url), [], {
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    windowsHide: true,
    env: { ...process.env, PORT: '3011', SQLDB_DATA_DIR: 'data/browser-tests' },
  });
  let stderr = '';
  server.stderr.on('data', (data) => (stderr += data));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      server.kill();
      reject(new Error(`Test server startup timed out. ${stderr}`));
    }, 15000);
    server.once('message', (message) => {
      if (message.ready) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Test server exited (${code}). ${stderr}`));
    });
  });
  return async () => {
    const exit = new Promise((resolve) => server.once('exit', resolve));
    const timer = setTimeout(() => server.kill(), 5000);
    server.send({ shutdown: true });
    await exit;
    clearTimeout(timer);
  };
}
