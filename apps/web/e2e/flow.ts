import { test as base, expect, type Locator, type Page } from "@playwright/test";

/**
 * Like `./fixtures`, every test starts from the seed data: the demo keys are cleared only on the tab's
 * first page load, so a `page.reload()` keeps what the flow saved (and who is signed in).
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

export type DemoUser = "Sujith" | "Aditi Rao" | "Kabir Menon" | "Meera Iyer" | "Farah Khan" | "Rajesh Patil" | "Priya Nair" | "Neha Kulkarni" | "Anil Mehta";

/** Seed accounts (apps/web/src/data/seed/users.json) with the role label the sign-in page shows. */
export const ACCOUNTS: Record<DemoUser, { role: string; email: string; password: string }> = {
  Sujith: { role: "Founder", email: "sujith@enzi.example", password: "founder-demo" },
  "Aditi Rao": { role: "Sourcing", email: "aditi@enzi.example", password: "sourcing-demo" },
  "Kabir Menon": { role: "Designer", email: "kabir@enzi.example", password: "design-demo" },
  "Meera Iyer": { role: "Quality control", email: "meera@enzi.example", password: "quality-demo" },
  "Farah Khan": { role: "Finance", email: "farah@enzi.example", password: "finance-demo" },
  "Rajesh Patil": { role: "Warehouse", email: "rajesh@enzi.example", password: "warehouse-demo" },
  "Priya Nair": { role: "Store manager", email: "priya@enzi.example", password: "store-demo" },
  "Neha Kulkarni": { role: "Customer service", email: "neha@enzi.example", password: "support-demo" },
  "Anil Mehta": { role: "Auditor", email: "anil@enzi.example", password: "auditor-demo" },
};

export const userCard = (page: Page) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: /^Signed in as / });

const onSignIn = (page: Page) => /\/sign-in\/?$/.test(new URL(page.url()).pathname);
const onToday = (page: Page) => /\/today\/?$/.test(new URL(page.url()).pathname);

/** Clicks `trigger` until `shows` is visible: a click that lands before hydration does nothing. */
async function clickUntil(trigger: Locator, shows: Locator) {
  await expect(async () => {
    if (!(await shows.isVisible())) await trigger.click();
    await expect(shows).toBeVisible({ timeout: 1_000 });
  }).toPass();
}

/** Signs in with a one-click button on the sign-in page's "Try a demo account" panel; lands on Today. */
export async function signInAs(page: Page, name: DemoUser) {
  if (page.url() === "about:blank" || !onSignIn(page)) await page.goto("/sign-in");
  const button = page
    .getByRole("region", { name: "Try a demo account" })
    .getByRole("button", { name: `Sign in as ${name}, ${ACCOUNTS[name].role}` });
  await expect(button).toBeVisible();
  // A click before hydration does nothing; click again until the app moves on.
  await expect(async () => {
    if (onSignIn(page)) await button.click();
    await expect(page).toHaveURL(/\/today\/?$/, { timeout: 1_000 });
  }).toPass();
  await expect(userCard(page)).toHaveAccessibleName(new RegExp(`^Signed in as ${name}\\.`));
}

/** Fills the email and password form and presses Continue (the caller asserts the outcome). */
export async function signInWithPassword(page: Page, email: string, password: string) {
  if (page.url() === "about:blank" || !onSignIn(page)) await page.goto("/sign-in");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Sign in to ENZI" })).toBeVisible();
  const email$ = main.getByLabel("Work email");
  const password$ = main.getByLabel("Password", { exact: true });
  // Typing before hydration is wiped when React takes over, so retry until both values stick.
  await expect(async () => {
    await email$.fill(email);
    await password$.fill(password);
    await expect(email$).toHaveValue(email, { timeout: 500 });
    await expect(password$).toHaveValue(password, { timeout: 500 });
  }).toPass();
  await main.getByRole("button", { name: "Continue" }).click();
}

/** Switches account through the sidebar menu ("Switch demo account" → demo panel), then returns to the page the test was on. */
export async function switchTo(page: Page, name: DemoUser) {
  const back = page.url();
  const item = page.getByRole("menuitem", { name: "Switch demo account" });
  await clickUntil(userCard(page), item);
  await item.click();
  await expect(page).toHaveURL(/\/sign-in\/?$/);
  await signInAs(page, name);
  if (!/\/today\/?$/.test(new URL(back).pathname)) await page.goto(back);
  else expect(onToday(page)).toBe(true);
}

/** Signs out through the sidebar user menu. */
export async function signOut(page: Page) {
  const item = page.getByRole("menuitem", { name: "Sign out" });
  await clickUntil(userCard(page), item);
  await item.click();
}

/** Opens a Radix select by its accessible name and picks an option. */
export async function pick(page: Page, combobox: string | Locator, option: string | RegExp) {
  const trigger = typeof combobox === "string" ? page.getByRole("combobox", { name: combobox }) : combobox;
  const item = page.getByRole("option", { name: option });
  await clickUntil(trigger, item);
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

/** Record URLs (ADR-029): the id travels in the query string. */
export const viewUrl = (kind: string, id: string) => `/buying/${kind}/view?id=${encodeURIComponent(id)}`;
export const editUrl = (kind: string, id: string) => `/buying/${kind}/edit?id=${encodeURIComponent(id)}`;
/** Matches a record view URL of that kind, any id. */
export const viewRe = (kind: string) => new RegExp(`/buying/${kind}/view/?\\?id=[^&]+$`);
