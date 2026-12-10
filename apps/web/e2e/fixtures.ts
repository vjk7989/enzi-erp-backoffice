import { test as base, expect } from "@playwright/test";

/** Every test starts from the seed data: demo keys are cleared before the page's own scripts run. */
export const test = base.extend({
  page: async ({ page }, provide) => {
    // Only on the tab's first load, so a reload keeps what the test did.
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem("e2e:seeded")) return;
      window.sessionStorage.setItem("e2e:seeded", "1");
      for (const key of Object.keys(window.localStorage)) if (key.startsWith("enzi:")) window.localStorage.removeItem(key);
    });
    await provide(page);
  },
});

export { expect };
