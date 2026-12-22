import { type Locator, type Page } from "@playwright/test";
import { expect } from "./flow";

// Shared steps for the Money (finance) specs, plan S6.24.

/** Fills an input until the value sticks: typing before hydration is wiped when React takes over. */
export async function fillStable(input: Locator, value: string) {
  await expect(async () => {
    await input.fill(value);
    await expect(input).toHaveValue(value, { timeout: 500 });
  }).toPass();
}

/**
 * Money overview → "Post new events". The button is enabled only once the app has hydrated and loaded what is pending,
 * so one click lands. Returns how many journals the run posted.
 */
export async function postNewEvents(page: Page): Promise<number> {
  const main = page.getByRole("main");
  await page.goto("/money");
  await expect(main.getByRole("heading", { level: 1, name: "Money overview" })).toBeVisible();
  const button = main.getByRole("button", { name: "Post new events" });
  await expect(button).toBeEnabled();
  await button.click();
  const status = main.getByRole("status").filter({ hasText: /^Posted \d+ new journals?/ });
  await expect(status).toBeVisible({ timeout: 90_000 });
  // Both books have nothing left waiting.
  for (const book of ["ENZI Singapore", "ENZI India"]) {
    await expect(main.getByRole("region", { name: `${book} book` })).toContainText(/Waiting to post\s*0\s*Last posted/);
  }
  return Number(/^Posted (\d+)/.exec((await status.textContent())!)![1]);
}

/** The trial balance totals line for a book, for the fiscal year to date. */
export async function trialBalanceTotals(page: Page, company: "ENZI Singapore" | "ENZI India") {
  const main = page.getByRole("main");
  if (!/\/money\/journals\/trial-balance\/?$/.test(new URL(page.url()).pathname)) await page.goto("/money/journals/trial-balance");
  await expect(main.getByRole("heading", { level: 1, name: "Trial balance" })).toBeVisible();
  const trigger = main.getByRole("combobox", { name: "Company" });
  if (((await trigger.textContent()) ?? "").trim() !== company) {
    await expect(async () => {
      await trigger.click();
      await page.getByRole("option", { name: company }).click({ timeout: 1_000 });
    }).toPass();
  }
  await expect(trigger).toHaveText(company);
  const totals = main.getByTestId("tb-totals");
  await expect(totals).toBeVisible();
  const text = (await totals.textContent())!;
  const [, dr, cr] = /Total debit ([\d,.-]+) · Total credit ([\d,.-]+)/.exec(text)!;
  return { text, debit: Number(dr!.replace(/,/g, "")), credit: Number(cr!.replace(/,/g, "")) };
}

/** Number shown in a money string such as "SGD 3,578" or "3998.50". */
export const amountOf = (text: string) => Number(text.replace(/[^\d.-]/g, ""));

/** The E9 R1 worked example, balanced (3100 Retained earnings Dr 50000 added): Dr 1100, 1300, 3100 · Cr 2000, 3000. */
export const OPENING_R1: { code: string; debit?: string; credit?: string }[] = [
  { code: "1100", debit: "800000" },
  { code: "1300", debit: "450000" },
  { code: "2000", credit: "300000" },
  { code: "3000", credit: "1000000" },
  { code: "3100", debit: "50000" },
];

/** Turns the table's pages until the field is on screen: the opening form has more accounts than one page holds. */
async function showField(main: Locator, field: Locator) {
  if (await field.count()) return;
  const previous = main.getByRole("button", { name: "Previous" });
  while (await previous.isEnabled()) await previous.click();
  for (let i = 0; i < 3 && !(await field.count()); i++) await main.getByRole("button", { name: "Next" }).click();
  await expect(field, "the field is on none of the first four pages").toHaveCount(1);
}

/** Types opening balance rows into Money › Books › Opening balances (inputs ob-dr-<code> / ob-cr-<code>). */
export async function fillOpening(page: Page, rows: { code: string; debit?: string; credit?: string }[]) {
  const main = page.getByRole("main");
  for (const r of rows) {
    for (const [side, value] of [["dr", r.debit], ["cr", r.credit]] as const) {
      if (!value) continue;
      const field = main.locator(`#ob-${side}-${r.code}`);
      await showField(main, field);
      await fillStable(field, value);
    }
  }
}

/**
 * E9.2: a period closes only once its book has opening balances. Posts the balanced R1 example through the opening balances
 * page of the book (same amounts in SGD for co-sg); does nothing when the book already shows its posted view.
 */
export async function postOpeningBalances(page: Page, companyId: "co-sg" | "co-in") {
  const main = page.getByRole("main");
  await page.goto(`/money/books/opening?id=${companyId}`);
  await expect(main.getByRole("heading", { level: 1, name: "Opening balances" })).toBeVisible();
  const posted = main.getByText(/^Posted as JE-/);
  const post = main.getByRole("button", { name: "Post opening balances" });
  await expect(posted.or(post)).toBeVisible();
  if (await posted.isVisible()) return;
  await fillOpening(page, OPENING_R1);
  await expect(main.getByRole("group", { name: "Opening totals" })).toContainText(/Difference \D*0\.00/);
  await post.click();
  await expect(posted).toBeVisible();
}

/**
 * E9.5: Money › Periods → the row's "Checklist" link → the month close checklist page, once the check has run.
 * Returns the page's main region (it holds the "Close checklist" list and the buttons).
 */
export async function openChecklist(page: Page, periodId: string) {
  const main = page.getByRole("main");
  await page.goto("/money/periods");
  const link = main.getByRole("row").filter({ hasText: periodId }).getByRole("link", { name: "Checklist", exact: true });
  await expect(link).toHaveAttribute("href", new RegExp(`/money/periods/view/?\\?id=${periodId}$`));
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/money/periods/view/?\\?id=${periodId}$`));
  await expect(main.getByRole("list", { name: "Close checklist" })).toBeVisible();
  await expect(main.getByText("Checking the period...")).toHaveCount(0);
  return main;
}

/** The top-level rows of the close checklist (not the exceptions sub-list). */
export const checklistRows = (main: Locator) => main.getByRole("list", { name: "Close checklist" }).locator(":scope > li");
