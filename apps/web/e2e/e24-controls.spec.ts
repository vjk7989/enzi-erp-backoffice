import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";
import { fillStable, postNewEvents } from "./money";

// Story E24.8: one flow per control of epic E24 (editable role rights, month-end revaluation, module locks).
// The clock is at 5 January 2027, so December 2026 has ended.

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-05T10:00:00+05:30") });
});

test("1. the founder gives Sourcing the invoice right, Aditi uses it, and loses it when the role goes back to the defaults", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  const invoice = "/buying/invoices/view?id=inv-000001";
  const accept = main.getByRole("button", { name: "Approve and accept the difference" });
  const hold = main.getByRole("button", { name: "Hold the payment" });
  const release = main.getByRole("button", { name: "Release the hold" });
  const right = main.getByRole("checkbox", { name: "Approve, hold, release and pay invoices", exact: true });

  // By default Sourcing sees the invoice but cannot decide on it.
  await signInAs(page, "Aditi Rao");
  await page.goto(invoice);
  await expect(main.getByRole("heading", { level: 2, name: "120 m billed that we cannot match" })).toBeVisible();
  await expect(accept).toHaveCount(0);
  await expect(hold).toHaveCount(0);

  await switchTo(page, "Sujith");
  await page.goto("/settings/roles/edit");
  await pick(page, "Role", "Sourcing");
  await expect(right).toBeEnabled();
  await expect(right).not.toBeChecked();
  await right.click();
  await expect(right).toBeChecked();
  await main.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Sourcing saved.")).toBeVisible();

  // Aditi now decides: she holds the payment, and the hold is saved.
  await switchTo(page, "Aditi Rao");
  await page.goto(invoice);
  await expect(accept).toBeVisible();
  await hold.click();
  const dialog = page.getByRole("dialog", { name: "Hold the payment?" });
  await dialog.getByLabel("Why is it held?").fill("Waiting for the rest of the cloth.");
  await dialog.getByRole("button", { name: "Hold the payment" }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(main.getByRole("heading", { level: 1 })).toContainText("is on hold");
  await expect(release).toBeVisible();

  await switchTo(page, "Sujith");
  await page.goto("/settings/roles/edit");
  await pick(page, "Role", "Sourcing");
  await expect(right).toBeChecked();
  await main.getByRole("button", { name: "Back to defaults" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Back to defaults" }).click();
  await expect(page.getByText("Sourcing is back to the defaults.")).toBeVisible();
  await expect(right).not.toBeChecked();

  // The same held invoice: Aditi can no longer release it.
  await switchTo(page, "Aditi Rao");
  await page.goto(invoice);
  await expect(main.getByRole("heading", { level: 1 })).toContainText("is on hold");
  await expect(release).toHaveCount(0);
  await expect(accept).toHaveCount(0);
});

test("2. finance adds a month-end rate, posts the December revaluation, and its journals are dated 31 December and 1 January", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  await page.goto("/money/fx");
  await main.getByRole("button", { name: "Add rate" }).click();
  const rate = page.getByRole("dialog");
  await pick(page, rate.getByRole("combobox", { name: "From" }), "USD");
  await pick(page, rate.getByRole("combobox", { name: "To" }), "SGD");
  await fillStable(rate.getByLabel("Date"), "2026-12-31");
  await fillStable(rate.getByLabel("Rate"), "1.4");
  await rate.getByRole("button", { name: "Save rate" }).click();
  await expect(rate).toBeHidden();
  await expect(main.getByRole("button", { name: "Edit USD to SGD on 2026-12-31" })).toBeVisible();

  await postNewEvents(page);

  await page.goto("/money/fx/revaluation?period=co-sg-2026-09");
  // USD is valued at the rate just added.
  const usd = main.getByRole("table", { name: "Revaluation by currency" }).getByRole("row").filter({ hasText: "USD" });
  await expect(usd.getByRole("cell").nth(3)).toHaveText("1.4");
  await expect(usd.getByRole("cell").nth(4)).toHaveText("31 Dec");
  await main.getByRole("button", { name: "Post revaluation" }).click();
  const dialog = page.getByRole("dialog", { name: "Post the revaluation of co-sg-2026-09?" });
  await dialog.getByRole("button", { name: "Post", exact: true }).click();
  await expect(dialog).toBeHidden();
  const links = main.getByRole("status").filter({ hasText: /^Posted:/ }).getByRole("link");
  await expect(links).toHaveCount(2);
  const [revaluation, reversal] = (await links.allTextContents()).map((n) => n.trim());

  for (const [number, date] of [[revaluation!, "31 Dec"], [reversal!, "1 Jan"]] as const) {
    await page.goto(`/money/journals/view?id=${number}`);
    await expect(main.getByRole("heading", { level: 1, name: number })).toBeVisible();
    await expect(main.getByText(date, { exact: true })).toBeVisible();
  }
  await expect(main.getByRole("link", { name: revaluation!, exact: true })).toBeVisible();
});

/** A balanced manual journal (money module) in the Singapore book, dated in November; presses "Post journal". */
async function postNovemberJournal(page: Page) {
  const main = page.getByRole("main");
  await page.goto("/money/journals/manual");
  await fillStable(main.getByLabel("Memo", { exact: true }), "E2E November entry");
  await fillStable(main.getByLabel("Date", { exact: true }), "2026-11-20");
  await pick(page, "Account 1", "1100 Bank");
  await fillStable(main.locator("#mj-amt-0"), "250");
  await pick(page, "Account 2", "3000 Share capital");
  await pick(page, main.locator("#mj-side-1"), "Credit");
  await fillStable(main.locator("#mj-amt-1"), "250");
  await main.getByRole("button", { name: "Post journal" }).click();
}

/** Money › Periods → Module locks → Change: Singapore's money lock to `month`, saved. Returns the dialog. */
async function changeMoneyLock(page: Page, month: string, reason?: string) {
  await page.goto("/money/periods");
  await page.getByRole("region", { name: "Module locks" }).getByRole("button", { name: "Change" }).click();
  const dialog = page.getByRole("dialog", { name: "Change a module lock" });
  await pick(page, dialog.getByRole("combobox", { name: "Company" }), "ENZI Singapore");
  await pick(page, dialog.getByRole("combobox", { name: "Module" }), "Money");
  await pick(page, dialog.getByRole("combobox", { name: "Lock to the end of" }), month);
  if (reason !== undefined) await dialog.getByLabel("Your reason").fill(reason);
  await dialog.getByRole("button", { name: "Save lock" }).click();
  return dialog;
}

test("3. finance locks Singapore's money module, a posting there is refused, and only the founder can move the lock back", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  const money = main.getByRole("list", { name: "Locks by module" }).getByRole("listitem").filter({ hasText: /^Money/ });
  await signInAs(page, "Farah Khan");
  await postNewEvents(page);

  let dialog = await changeMoneyLock(page, "November 2026");
  await expect(dialog).toBeHidden();
  await expect(money).toContainText("ENZI Singapore: Locked to 30 Nov 2026");

  await postNovemberJournal(page);
  await expect(main.getByRole("alert")).toHaveText("Money is locked to 2026-11-30 for ENZI Singapore; nothing can be posted on 2026-11-20.");
  await expect(page).toHaveURL(/\/money\/journals\/manual\/?$/);

  dialog = await changeMoneyLock(page, "No lock");
  await expect(dialog.getByRole("alert")).toHaveText("Only the founder can move a lock back or remove it.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(money).toContainText("ENZI Singapore: Locked to 30 Nov 2026");

  await switchTo(page, "Sujith");
  dialog = await changeMoneyLock(page, "No lock");
  await expect(dialog.getByRole("alert")).toHaveText("Say why the lock is being moved back.");
  await dialog.getByLabel("Your reason").fill("A late November entry");
  await dialog.getByRole("button", { name: "Save lock" }).click();
  await expect(dialog).toBeHidden();
  await expect(money).toContainText("ENZI Singapore: Open");

  // The lock was the only thing in the way.
  await postNovemberJournal(page);
  await expect(page).toHaveURL(/\/money\/journals\/view\/?\?id=JE-SG-/);
});
