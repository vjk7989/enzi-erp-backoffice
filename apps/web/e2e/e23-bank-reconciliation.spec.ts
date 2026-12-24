import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";
import { checklistRows, fillStable, openChecklist, postNewEvents, postOpeningBalances } from "./money";

// Epic E23 (docs/bmad/epics/e23-bank-reconciliation.md, E23.12): India's main account from opening balances to a finished
// reconciliation (the R9 worked example), then its refusals. The clock is at 22 December 2026, so November has ended.

const ACCOUNT = "/money/bank/view?id=bank-in-main";
const IMPORT = "/money/bank/import?id=bank-in-main";
const NOV = "co-in-2026-08";
const UNRECONCILED = "India main account is not reconciled to 2026-11-30.";

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-22T10:00:00+05:30") });
});

/** The India main account page, on one of its views. */
async function view(page: Page, tab: "Statement lines" | "Needs you" | "Matched") {
  const main = page.getByRole("main");
  await page.goto(ACCOUNT);
  await expect(main.getByRole("heading", { level: 1, name: "India main account" })).toBeVisible();
  const trigger = main.getByRole("tab", { name: tab });
  await expect(async () => {
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass();
}

test("finance reconciles India's main account to a zero difference, and the refusals hold", async ({ page }) => {
  test.setTimeout(420_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  // 1. Opening balances (1100 Dr 8,00,000.00) and the seeded settlement STL-000001 (three payouts on 10 December).
  await postOpeningBalances(page, "co-in");
  await page.goto("/money/store-money");
  const post = main.getByRole("button", { name: "Post matched rows" });
  await post.click();
  await expect(post).toHaveCount(0);

  // 2. A petty cash account, and a transfer to it that will not be on the statement.
  await page.goto("/money/bank/new");
  await expect(main.getByRole("heading", { level: 1, name: "New account" })).toBeVisible();
  await pick(page, "Kind", "Cash");
  await fillStable(main.getByLabel("Name", { exact: true }), "Petty cash");
  await fillStable(main.getByLabel("Start date"), "2026-11-01");
  await main.getByRole("button", { name: "Add account" }).click();
  await expect(page).toHaveURL(/\/money\/bank\/?$/);
  await expect(main.getByRole("link", { name: "Petty cash", exact: true })).toBeVisible();

  await page.goto("/money/bank/transfers");
  await main.getByRole("button", { name: "New transfer" }).click();
  const transfer = page.getByRole("dialog", { name: "New transfer" });
  await pick(page, transfer.getByRole("combobox", { name: "From" }), "India main account (IN)");
  await pick(page, transfer.getByRole("combobox", { name: "To" }), "Petty cash (IN)");
  await fillStable(transfer.getByLabel("Date"), "2026-12-15");
  await fillStable(transfer.getByLabel("Amount"), "10000");
  await transfer.getByRole("button", { name: "Post transfer" }).click();
  await expect(transfer).toBeHidden();
  await expect(main.getByRole("row").filter({ hasText: "TRF-000001" })).toContainText("Posted");

  // 3. Import the demo statement: the settlement payout as one line, and a bank charge.
  await page.goto(IMPORT);
  const text = main.getByLabel("Or paste the statement");
  const demoButton = main.getByRole("button", { name: "Load demo statement" });
  await expect(demoButton).toBeEnabled();
  await demoButton.click();
  await expect(text).toHaveValue(/BANK CHARGES/);
  const statement = await text.inputValue();
  await main.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("2 lines were imported.")).toBeVisible();
  await expect(page).toHaveURL(/\/money\/bank\/view\/?\?id=bank-in-main$/);

  // 4. The settlement group matched by itself: one line of 14,348.20 against three journals.
  await view(page, "Matched");
  const group = main.getByRole("table", { name: "Matched" }).getByRole("row").filter({ hasText: "14,348.20" });
  await expect(group).toContainText("Matched by the system");
  await expect(group.getByRole("link", { name: /^JE-IN-/ })).toHaveCount(3);

  // 5. Categorise the bank charge, remembering it.
  await view(page, "Needs you");
  await main.getByRole("button", { name: /^Match BANK CHARGES/ }).click();
  const match = page.getByRole("dialog", { name: "Match statement line" });
  await pick(page, match.getByRole("combobox", { name: "Account for what is left" }), "6500 · Bank charges");
  await match.getByRole("checkbox", { name: "Do this every time" }).check();
  await expect(match.getByLabel("Description contains")).toHaveValue("BANK CHARGES");
  await match.getByRole("button", { name: "Post and match" }).click();
  await expect(match).toBeHidden();
  await expect(main.getByText("Every line is matched.")).toBeVisible();

  // The same file a second time adds nothing.
  await page.goto(IMPORT);
  await expect(demoButton).toBeEnabled();
  await fillStable(text, statement);
  await main.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("0 lines were imported. 2 lines were already imported.")).toBeVisible();

  // Until the account is reconciled, November cannot close.
  await openChecklist(page, NOV);
  const bankRow = checklistRows(main).filter({ hasText: "Bank accounts are reconciled" });
  await expect(bankRow).toContainText("To do");
  await expect(bankRow).toContainText(UNRECONCILED);
  await expect(main.getByRole("button", { name: "Close period" })).toBeDisabled();

  // 6. The closing balance from the statement: difference 0, finish.
  await page.goto("/money/bank/reconcile?id=bank-in-main");
  await expect(main.getByRole("heading", { level: 1, name: "Reconcile: India main account" })).toBeVisible();
  await fillStable(main.getByLabel("Statement end date"), "2026-12-15");
  await fillStable(main.getByLabel("Closing balance"), "8,14,098.20");
  const figure = (label: string) => main.locator('[data-slot="fact-cell"]').filter({ has: page.getByText(label, { exact: true }) });
  await expect(figure("Difference")).toContainText("₹0.00");
  // The transfer is in the books and not at the bank yet.
  await expect(figure("Book balance")).toContainText("₹8,04,098.20");
  await main.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByText("Reconciled to 2026-12-15.")).toBeVisible();

  // A match inside the reconciled range cannot be undone.
  await view(page, "Matched");
  await main.getByRole("button", { name: /^Undo BANK CHARGES/ }).click();
  await expect(main.getByRole("alert")).toHaveText("This line is reconciled (to 2026-12-15). Undo that reconciliation first.");
  await expect(main.getByRole("table", { name: "Matched" }).getByRole("row").filter({ hasText: "BANK CHARGES" })).toHaveCount(1);

  // With everything posted, November's bank row is Done and the month closes.
  await postNewEvents(page);
  await openChecklist(page, NOV);
  await expect(bankRow).toContainText("Done");
  await expect(checklistRows(main).filter({ hasText: /^To do/ })).toHaveCount(0);
  await main.getByRole("button", { name: "Close period" }).click();
  await expect(main.getByText(/^Closed by Farah Khan, /)).toBeVisible();

  // An auditor reads the account but cannot import.
  await switchTo(page, "Anil Mehta");
  await page.goto(ACCOUNT);
  await expect(main.getByRole("heading", { level: 1, name: "India main account" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Import statement" })).toHaveCount(0);
  await page.goto(IMPORT);
  await expect(main.getByText("Only finance or the founder can import statements.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Import", exact: true })).toHaveCount(0);
});
