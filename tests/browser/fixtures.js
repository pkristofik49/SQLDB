import { test as base, expect } from '@playwright/test';

export const test = base.extend({
  appLocale: ['cs', { option: true }],
  page: async ({ page, appLocale }, use) => {
    if (appLocale)
      await page.addInitScript((locale) => {
        if (!localStorage.getItem('sqldb-locale'))
          localStorage.setItem('sqldb-locale', locale);
      }, appLocale);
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

export async function openPostgresUser(page, name) {
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Nová databáze' }).click();
  await dialog.getByLabel('Název databáze', { exact: true }).fill(name);
  await dialog.getByLabel('Databáze', { exact: true }).fill('example');
  await dialog.getByRole('button', { name: 'Uložit databázi' }).click();
  await expect(dialog).not.toBeVisible();
  await page
    .getByRole('button', { name: `Přidat uživatele do ${name}`, exact: true })
    .click();
  await dialog.getByLabel('Název uživatele / přístupu').fill('Reader');
  await dialog.getByLabel('Uživatelské jméno').fill('reader');
}
