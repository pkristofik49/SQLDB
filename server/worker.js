import { connectAdapter } from './adapters.js';

process.once('message', async ({ profile, password }) => {
  try {
    const adapter = await connectAdapter(profile, password, (activity) => {
      if (process.connected)
        try {
          process.send({ type: 'activity', activity }, () => {});
        } catch {}
    });
    password = undefined;
    process.send({ id: 'ready', result: true });
    let chain = Promise.resolve();
    process.on('message', ({ id, method, args }) => {
      chain = chain.then(async () => {
        try {
          process.send({ id, result: await adapter[method](...args) });
        } catch (error) {
          process.send({ id, error: error.message });
        }
      });
    });
    process.on('disconnect', () => process.exit(0));
  } catch (error) {
    process.send({ id: 'ready', error: error.message });
  }
});
