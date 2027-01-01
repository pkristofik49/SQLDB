import { connectWorksheets } from './worksheet-sessions.js';
import { adapterFor } from './adapters.js';

process.once('message', async ({ profile, password, newPassword }) => {
  try {
    if (newPassword !== undefined) {
      const adapter = adapterFor(profile.type);
      await adapter.changePassword(profile, password, newPassword);
      process.send({ id: 'ready', result: {} });
      return;
    }
    profile.queryOptions = {};
    const adapter = await connectWorksheets(profile, password, (activity) => {
      if (process.connected)
        try {
          process.send({ type: 'activity', activity }, () => {});
        } catch {}
    });
    password = undefined;
    process.send({
      id: 'ready',
      result: {
        passwordWarning: adapter.passwordWarning,
      },
    });
    let chain = Promise.resolve();
    process.on('message', ({ id, method, args, options, updatePassword }) => {
      // Interrupt the active driver outside the serialized execution queue.
      if (method === 'cancelQuery') {
        adapter.cancelQuery(...args).then(
          (result) => process.send({ id, result }),
          (error) => process.send({ id, error: error.message }),
        );
        return;
      }
      if (updatePassword !== undefined) {
        adapter.updatePassword(updatePassword);
        return;
      }
      chain = chain.then(async () => {
        try {
          Object.assign(profile.queryOptions, options);
          process.send({ id, result: await adapter[method](...args) });
        } catch (error) {
          process.send({
            id,
            error: error.message,
            dbmsOutput: error.dbmsOutput,
            transactionActive: error.transactionActive,
          });
        }
      });
    });
    process.on('disconnect', () => process.exit(0));
  } catch (error) {
    process.send({ id: 'ready', error: error.message });
  }
});
