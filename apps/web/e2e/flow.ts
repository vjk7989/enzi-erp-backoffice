import { test as base, expect, type Locator, type Page } from "@playwright/test";

/**
 * Like `./fixtures`, every test starts from the seed data, but the demo keys are cleared only on the
 * first page load of the tab. `./fixtures` clears them on every load, so a `page.reload()` there would
 * wipe what the flow just saved; these flows must prove that state survives a reload.
 */
export const test = base.extend({
  page: async ({ page }, provide) => {
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem("e2e:seed-cleared")) return;
      for (const key of Object.keys(window.localStorage)) if (key.startsWith("enzi:")) window.localStorage.removeItem(key);
      window.sessionStorage.setItem("e2e:seed-cleared", "1");
    });
    await provide(page);
  },
});

export { expect };

export type DemoUser = "Sujith" | "Aditi Rao" | "Kabir Menon" | "Meera Iyer" | "Farah Khan" | "Rajesh Patil";

/** Clicks `trigger` until `shows` is visible: a click that lands before hydration opens nothing. */
async function openUntil(trigger: Locator, shows: Locator) {
  await expect(async () => {
    if (!(await shows.isVisible())) await trigger.click();
    await expect(shows).toBeVisible({ timeout: 1_000 });
  }).toPass();
}

/** Switches the demo user through the sidebar user card. */
export async function useConsoleAs(page: Page, name: DemoUser) {
  const card = page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: /Switch the demo user/ });
  const item = page.getByRole("menuitem", { name: new RegExp(`^${name}\\b`) });
  await openUntil(card, item);
  await item.click();
  await expect(card).toHaveAccessibleName(`Signed in as ${name}. Switch the demo user`);
}

/** Opens a Radix select by its accessible name and picks an option. */
export async function pick(page: Page, combobox: string | Locator, option: string | RegExp) {
  const trigger = typeof combobox === "string" ? page.getByRole("combobox", { name: combobox }) : combobox;
  const item = page.getByRole("option", { name: option });
  await openUntil(trigger, item);
  await item.click();
  await expect(page.getByRole("listbox")).toBeHidden();
}

/** A local calendar date `days` from today, as a date input wants it (yyyy-mm-dd). */
export function localDate(days = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Reloads the page and waits for the page heading, so assertions run against the persisted state. */
export async function reload(page: Page) {
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/** The lifecycle stepper's current step (marked with aria-current="step"). */
export function currentStep(page: Page) {
  return page.getByRole("main").locator('li[aria-current="step"]');
}
