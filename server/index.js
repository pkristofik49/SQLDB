import { createStore, dataDir } from './store.js';
import { seedDemo } from './demo.js';
import { createSessions } from './sessions.js';
import { createApp } from './app.js';

const store = createStore();
seedDemo(dataDir, store);
const sessions = createSessions();
const app = createApp(store, sessions);
const port = Number(process.env.PORT || 3001);
const server = app.listen(port, '127.0.0.1', () => {
  console.log(`SQLDB server: http://127.0.0.1:${port}`);
  if (process.send) process.send({ ready: true });
});
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  await sessions.shutdown();
  server.close(() => {
    store.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('message', (message) => {
  if (message?.shutdown) shutdown();
});
process.on('disconnect', shutdown);
