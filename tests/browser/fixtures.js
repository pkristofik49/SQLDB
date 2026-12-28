import { test as base, expect } from '@playwright/test';

export const test = base.extend({
  page: async ({ page }, use) => {
    const sessions = new Set(),
      pending = new Set();
    page.on('response', (response) => {
      if (
        response.request().method() !== 'POST' ||
        !/\/connections\/[^/]+\/connect$/.test(response.url())
      )
        return;
      const read = response
        .json()
        .then((data) => {
          if (data.sessionId) sessions.add(data.sessionId);
        })
        .catch(() => {});
      pending.add(read);
      read.finally(() => pending.delete(read));
    });
    try {
      await use(page);
    } finally {
      await page.context().setOffline(false);
      await Promise.allSettled([...pending]);
      for (const id of sessions)
        await page.request
          .delete(`/api/sessions/${id}`, { data: {} })
          .catch(() => {});
    }
  },
});
export { expect };
