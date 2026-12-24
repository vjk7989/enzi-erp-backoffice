import { type Page } from "@playwright/test";
import { expect, pick, signInAs, test } from "./flow";
import { checklistRows, fillStable, openChecklist, postNewEvents, postOpeningBalances } from "./money";

// Epic E23 edges (docs/bmad/epics/e23-bank-reconciliation.md R7, R9, R10; E23.12). The clock is at 22 December 2026, so
// December cannot close yet ("has not ended"): the Singapore close uses November (co-sg-2026-08), which has open foreign
// payables (INV-000009 in EUR). A month-end EUR rate makes November's revaluation something to post.

const SG = "bank-sg-main";
const SG_NAME = "Singapore main account";
const IN = "bank-in-main";
const SG_NOV = "co-sg-2026-08";
const IN_NOV = "co-in-2026-08";

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-22T10:00:00+05:30") });
});

/** A one-line statement in the default mapping (DD/MM/YYYY, one signed amount). */
const csv = (date: string, description: string, amount: string) => ["Date,Description,Reference,Amount", `${date},${description},,${amount}`, ""].join("\n");

/** Money › Bank and cash › account › Import statement, with pasted text. */
async function importText(page: Page, id: string, text: string) {
  const main = page.getByRole("main");
  await page.goto(`/money/bank/import?id=${id}`);
  await expect(main.getByRole("button", { name: "Load demo statement" })).toBeEnabled();
  await fillStable(main.getByLabel("Or paste the statement"), text);
  await main.getByRole("button", { name: "Import", exact: true }).click();
}

/** The account page, on one of its views. */
async function view(page: Page, id: string, name: string, tab: "Statement lines" | "Needs you" | "Matched") {
  const main = page.getByRole("main");
  await page.goto(`/money/bank/view?id=${id}`);
  await expect(main.getByRole("heading", { level: 1, name })).toBeVisible();
  const trigger = main.getByRole("tab", { name: tab });
  await expect(async () => {
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass();
}

/** Needs you → Match the line → leave everything to 6500 Bank charges → Post and match. Returns the dialog. */
async function categorise(page: Page, id: string, name: string, description: string) {
  await view(page, id, name, "Needs you");
  await page.getByRole("main").getByRole("button", { name: new RegExp(`^Match ${description}`) }).click();
  const dialog = page.getByRole("dialog", { name: "Match statement line" });
  await pick(page, dialog.getByRole("combobox", { name: "Account for what is left" }), "6500 · Bank charges");
  await dialog.getByRole("button", { name: "Post and match" }).click();
  return dialog;
}

/** Reconcile page: end date and closing balance from the statement, difference 0, Finish. */
async function reconcileSg(page: Page) {
  const main = page.getByRole("main");
  await page.goto(`/money/bank/reconcile?id=${SG}`);
  await expect(main.getByRole("heading", { level: 1, name: `Reconcile: ${SG_NAME}` })).toBeVisible();
  await fillStable(main.getByLabel("Statement end date"), "2026-11-30");
  await fillStable(main.getByLabel("Closing balance"), "799985");
  const figure = (label: string) => main.locator('[data-slot="fact-cell"]').filter({ has: page.getByText(label, { exact: true }) });
  // Opening 800,000.00 less the 15.00 fee; no "-0".
  await expect(figure("Starting balance")).toContainText(/8,?00,000\.00/);
  await expect(figure("Difference")).toContainText(/[^\d,.-]0\.00$/);
  await main.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByText("Reconciled to 2026-11-30.")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/money/bank/view/?\\?id=${SG}$`));
}

/** Account page → Past reconciliations → Undo the one to 30 November → confirm. */
async function undoNovember(page: Page) {
  const main = page.getByRole("main");
  await view(page, SG, SG_NAME, "Statement lines");
  await main.getByRole("button", { name: "Undo reconciliation to 2026-11-30" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Undo this reconciliation?" });
  await confirm.getByRole("button", { name: "Undo reconciliation" }).click();
  await expect(confirm).toBeHidden();
}

test("1. Singapore November: revalued but unreconciled is blocked by the bank row; reconciled, undone while open, reconciled again, it closes; then the undo is refused", async ({ page }) => {
  test.setTimeout(480_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await postOpeningBalances(page, "co-sg");

  // A November month-end EUR rate away from the booking rate, so the open EUR payable needs revaluing.
  await page.goto("/money/fx");
  await main.getByRole("button", { name: "Add rate" }).click();
  const rate = page.getByRole("dialog");
  await pick(page, rate.getByRole("combobox", { name: "From" }), "EUR");
  await pick(page, rate.getByRole("combobox", { name: "To" }), "SGD");
  await fillStable(rate.getByLabel("Date"), "2026-11-30");
  await fillStable(rate.getByLabel("Rate"), "1.5");
  await rate.getByRole("button", { name: "Save rate" }).click();
  await expect(rate).toBeHidden();
  await postNewEvents(page);

  // postRevaluation for November: open foreign payables exist, and the two journals post.
  await page.goto(`/money/fx/revaluation?period=${SG_NOV}`);
  await expect(main.getByRole("table", { name: "Revalued documents" })).toContainText("INV-000009");
  await main.getByRole("button", { name: "Post revaluation" }).click();
  const post = page.getByRole("dialog", { name: `Post the revaluation of ${SG_NOV}?` });
  await post.getByRole("button", { name: "Post", exact: true }).click();
  await expect(post).toBeHidden();
  await expect(main.getByRole("status").filter({ hasText: /^Posted:/ }).getByRole("link")).toHaveCount(2);

  // A statement line on 20 November: the account is now in use, and not reconciled.
  await importText(page, SG, csv("20/11/2026", "BANK FEE", "-15.00"));
  await expect(page.getByText("1 line was imported.")).toBeVisible();

  let checklist = await openChecklist(page, SG_NOV);
  const revaluationRow = checklistRows(checklist).filter({ hasText: "Foreign payables are revalued" });
  const bankRow = checklistRows(checklist).filter({ hasText: "Bank accounts are reconciled" });
  await expect(revaluationRow).toContainText("Done");
  await expect(bankRow).toContainText("To do");
  await expect(bankRow).toContainText(`${SG_NAME} is not reconciled to 2026-11-30.`);
  // The bank row is the only thing in the way.
  await expect(checklistRows(checklist).filter({ hasText: /^To do/ })).toHaveCount(1);
  await expect(checklist.getByRole("button", { name: "Close period" })).toBeDisabled();

  // Categorise the fee, then reconcile to the month end at a zero difference.
  const dialog = await categorise(page, SG, SG_NAME, "BANK FEE");
  await expect(dialog).toBeHidden();
  await expect(main.getByText("Every line is matched.")).toBeVisible();
  await reconcileSg(page);

  // R9: the latest reconciliation can be undone while November is open; the record stays, marked Undone.
  await undoNovember(page);
  await expect(page.getByText("The reconciliation is undone.")).toBeVisible();
  const past = main.getByRole("table", { name: "Past reconciliations" });
  await expect(past.getByRole("row").filter({ hasText: "2026-11-30" })).toContainText(/Undone.*Undone by Farah Khan/);
  await expect(main.locator('[data-slot="fact-cell"]').filter({ hasText: "Reconciled to" })).toContainText("Never");
  checklist = await openChecklist(page, SG_NOV);
  await expect(bankRow).toContainText("To do");

  // Reconciled again: every row is Done and November closes.
  await reconcileSg(page);
  checklist = await openChecklist(page, SG_NOV);
  await expect(bankRow).toContainText("Done");
  await expect(revaluationRow).toContainText("Done");
  await expect(checklistRows(checklist).filter({ hasText: /^To do/ })).toHaveCount(0);
  await checklist.getByRole("button", { name: "Close period" }).click();
  await expect(main.getByText(/^Closed by Farah Khan, /)).toBeVisible();

  // R9: once its month is closed, the same undo is refused and nothing changes.
  await undoNovember(page);
  await expect(main.getByRole("alert")).toHaveText("The month holding 2026-11-30 is closed.");
  await expect(main.locator('[data-slot="fact-cell"]').filter({ hasText: "Reconciled to" })).toContainText("2026-11-30");
  const status = (text: string) => past.getByRole("row").filter({ has: page.getByRole("cell", { name: text, exact: true }) });
  await expect(status("Finished")).toHaveCount(1);
  await expect(status("Undone")).toHaveCount(1);

  // Why November and not December: December has not ended on 22 December.
  checklist = await openChecklist(page, "co-sg-2026-09");
  await expect(checklist.getByRole("list", { name: "Close checklist" })).toContainText("co-sg-2026-09 has not ended; it ends on 2026-12-31.");
});

test("2. a statement line dated in a closed month cannot be categorised: the posting sentence says closed and the line stays open", async ({ page }) => {
  test.setTimeout(300_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await postOpeningBalances(page, "co-in");
  await postNewEvents(page);

  // India's November closes with no statement imported (no bank row yet).
  const checklist = await openChecklist(page, IN_NOV);
  await expect(checklistRows(checklist).filter({ hasText: "Bank accounts are reconciled" })).toHaveCount(0);
  await checklist.getByRole("button", { name: "Close period" }).click();
  await expect(main.getByText(/^Closed by Farah Khan, /)).toBeVisible();

  // A line dated in the closed month still imports (R3 only refuses reconciled dates).
  await importText(page, IN, csv("20/11/2026", "SERVICE FEE", "-250.00"));
  await expect(page.getByText("1 line was imported.")).toBeVisible();

  const dialog = await categorise(page, IN, "India main account", "SERVICE FEE");
  await expect(dialog.getByRole("alert")).toContainText(`${IN_NOV} is closed`);
  await expect(dialog.getByRole("alert")).toContainText("2026-11-20");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Nothing was matched: the line is still under Needs you after a fresh load.
  await view(page, IN, "India main account", "Needs you");
  await expect(main.getByRole("button", { name: /^Match SERVICE FEE/ })).toBeVisible();
  await view(page, IN, "India main account", "Matched");
  await expect(main.getByText("No line is matched yet.")).toBeVisible();
});

test("3. a store manager is refused at Bank and cash, its account page and its reconcile page", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Priya Nair");
  for (const path of ["/money/bank", `/money/bank/view?id=${SG}`, `/money/bank/reconcile?id=${IN}`]) {
    await page.goto(path);
    await expect(main.getByText("You don't have access to Money.")).toBeVisible();
    await expect(main.getByRole("heading", { level: 1, name: /main account/ })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Finish" })).toHaveCount(0);
  }
});
