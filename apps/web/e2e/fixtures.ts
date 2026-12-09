import { test as base, expect } from "@playwright/test";

/** Every test starts from the seed data: demo keys are cleared before the page's own scripts run. */
export const test = base.extend({
  page: async ({ page }, provide) => {
    await page.addInitScript(() => {
      for (const key of Object.keys(window.localStorage)) if (key.startsWith("enzi:")) window.localStorage.removeItem(key);
    });
    await provide(page);
  },
});

export { expect };
