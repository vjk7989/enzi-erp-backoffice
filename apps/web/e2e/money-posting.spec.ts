import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";
import { checklistRows, fillStable, openChecklist, postNewEvents, postOpeningBalances, trialBalanceTotals } from "./money";

// Plan S6.24 (Money e2e), flows 1–3: post new events once, the trial balance balances; a manual journal and its reversal;
// closing November 2026 (blockers listed → cleared → closed → a back-dated post refused → the founder reopens with a reason).
// E9.5: the close dialog is now the month close checklist page (/money/periods/view?id=), and a month closes only once its
// book has opening balances (E9.4), so flow 3 posts them first.

const NOV = "co-sg-2026-08";
const BACK_DATED = "2026-11-20";

type Manual = { memo: string; date?: string; amount?: string; debit?: string; credit?: string };

/** Fills the new manual journal form (Singapore book): one debit line and one credit line. */
async function fillManual(page: Page, j: Manual) {
  const main = page.getByRole("main");
  await page.goto("/money/journals/manual");
  await expect(main.getByRole("heading", { level: 1, name: "New manual journal" })).toBeVisible();
  await fillStable(main.getByLabel("Memo", { exact: true }), j.memo);
  if (j.date) await fillStable(main.getByLabel("Date", { exact: true }), j.date);
  await pick(page, "Account 1", j.debit ?? "1100 Bank");
  await fillStable(main.locator("#mj-amt-0"), j.amount ?? "250");
  await pick(page, "Account 2", j.credit ?? "3000 Share capital");
  await pick(page, main.locator("#mj-side-1"), "Credit");
  await fillStable(main.locator("#mj-amt-1"), j.amount ?? "250");
}

/** Opens the close checklist page of a period from Money › Periods (E9.5: it replaced the close dialog). */
const openClose = (page: Page, periodId: string) => openChecklist(page, periodId);

/** Leaves the checklist without closing ("Keep it open" in the old dialog). */
async function keepItOpen(page: Page) {
  await page.getByRole("main").getByRole("link", { name: "Back to periods" }).click();
  await expect(page).toHaveURL(/\/money\/periods\/?$/);
}

test("1. post new events posts once, a rerun posts 0, and the trial balance of both books balances (Dr = Cr)", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  // Before: nothing posted, so the trial balance is empty.
  await page.goto("/money/journals/trial-balance");
  await expect(main.getByText("No account moved in this period.")).toBeVisible();
  await expect(main.getByTestId("tb-totals")).toHaveCount(0);

  const first = await postNewEvents(page);
  expect(first).toBeGreaterThan(0);
  // The one seeded till close below its float stays an exception, with its reason.
  await expect(main.getByRole("status").filter({ hasText: /^Posted/ })).toHaveText(/; 1 could not post\.$/);
  await expect(main.getByRole("region", { name: "Exceptions" }).getByRole("row").filter({ hasText: "Till close ses-seed-13" })).toContainText("cash is below the float");

  // A rerun finds nothing new: 0 posted, and the journal count does not move.
  await page.goto("/money/journals");
  const count = main.getByText(/^1–\d+ of \d+$/).first();
  await expect(count).toBeVisible();
  const before = (await count.textContent())!;
  expect(Number(/of (\d+)/.exec(before)![1])).toBe(first);
  await page.goto("/money");
  const button = main.getByRole("button", { name: "Post new events" });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(main.getByRole("status").filter({ hasText: /^Posted/ })).toHaveText("Posted 0 new journals; 1 could not post.");
  await page.goto("/money/journals");
  await expect(main.getByText(/^1–\d+ of \d+$/).first()).toHaveText(before);

  for (const book of ["ENZI Singapore", "ENZI India"] as const) {
    const tb = await trialBalanceTotals(page, book);
    expect(tb.debit).toBeGreaterThan(0);
    expect(tb.debit).toBe(tb.credit);
    expect(tb.text).toMatch(/· Balanced$/);
  }
  // One month on its own balances too.
  await pick(page, "Period", "2026-11");
  await expect(main.getByTestId("tb-totals")).toHaveText(/· Balanced$/);
});

test("2. a manual journal must balance to post; reversing it posts the mirror entry and leaves the original untouched", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  // Unbalanced: Post stays disabled and the difference shows.
  await fillManual(page, { memo: "E2E owner top-up" });
  await fillStable(main.locator("#mj-amt-1"), "200");
  await expect(main.getByTestId("mj-totals")).toHaveText("Debit 250.00 · Credit 200.00 · Difference 50.00");
  await expect(main.getByRole("button", { name: "Post journal" })).toBeDisabled();
  await fillStable(main.locator("#mj-amt-1"), "250");
  await expect(main.getByTestId("mj-totals")).toHaveText("Debit 250.00 · Credit 250.00 · Balanced");
  await main.getByRole("button", { name: "Post journal" }).click();
  await expect(page).toHaveURL(/\/money\/journals\/view\/?\?id=JE-SG-/);
  const original = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  const originalUrl = page.url();
  const lines = main.getByRole("table", { name: "Journal lines" });
  await expect(lines.getByRole("row").filter({ hasText: "1100 Bank" })).toContainText("250.00");
  await expect(lines.getByRole("row").filter({ hasText: "3000 Share capital" })).toContainText("250.00");

  // Reverse: a reason is required.
  await main.getByRole("button", { name: "Reverse", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Reverse ${original}?` });
  const confirm = dialog.getByRole("button", { name: "Reverse journal" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Your reason").fill("   ");
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Your reason").fill("Posted to the wrong account");
  await confirm.click();
  await expect(page).toHaveURL(/\/money\/journals\/view\/?\?id=JE-SG-/);
  // The original's address matches too, so wait for the heading to change.
  await expect(main.getByRole("heading", { level: 1 })).not.toHaveText(original);
  const reversal = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  await expect(main.getByText("Reverses", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: original })).toBeVisible();
  // Sides swapped on the reversal; a reversal cannot itself be reversed.
  const revLines = main.getByRole("table", { name: "Journal lines" });
  await expect(revLines.getByRole("row").filter({ hasText: "1100 Bank" }).getByRole("cell").nth(2)).toHaveText("250.00");
  await expect(revLines.getByRole("row").filter({ hasText: "3000 Share capital" }).getByRole("cell").nth(1)).toHaveText("250.00");
  await expect(main.getByRole("button", { name: "Reverse", exact: true })).toBeDisabled();
  await expect(main.getByRole("button", { name: "Reverse", exact: true })).toHaveAttribute("title", "A reversal cannot be reversed.");

  // The original is unchanged, points at its reversal, and cannot be reversed twice.
  await page.goto(originalUrl);
  await expect(main.getByRole("heading", { level: 1, name: original })).toBeVisible();
  await expect(main.getByText("Reversed by", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: reversal })).toBeVisible();
  const origLines = main.getByRole("table", { name: "Journal lines" });
  await expect(origLines.getByRole("row").filter({ hasText: "1100 Bank" }).getByRole("cell").nth(1)).toHaveText("250.00");
  await expect(origLines.getByRole("row").filter({ hasText: "3000 Share capital" }).getByRole("cell").nth(2)).toHaveText("250.00");
  await expect(main.getByRole("button", { name: "Reverse", exact: true })).toHaveAttribute("title", "This journal is already reversed.");

  // The list marks the original reversed, and the pair nets to zero in the trial balance.
  await page.goto("/money/journals");
  const listRow = (n: string) => main.getByRole("row").filter({ has: page.getByRole("link", { name: n, exact: true }) });
  await expect(listRow(original)).toContainText("Reversed");
  await expect(listRow(reversal).getByText("Reversed", { exact: true })).toHaveCount(0);
  const tb = await trialBalanceTotals(page, "ENZI Singapore");
  expect(tb.debit).toBe(500);
  expect(tb.credit).toBe(500);
  await expect(main.getByRole("row").filter({ hasText: "1100 Bank" })).toContainText(/0\.00\s*250\.00\s*250\.00\s*0\.00/);
});

test("3. closing Nov 2026: blockers listed → cleared → closed; a back-dated post is refused; the founder reopens with a reason", async ({ page }) => {
  test.setTimeout(240_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  // E9.4: the Singapore book needs its opening balances before any month can close.
  await postOpeningBalances(page, "co-sg");

  // A draft journal dated in November is a second blocker.
  await fillManual(page, { memo: "E2E November accrual", date: BACK_DATED });
  await main.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/money\/journals\/?$/);
  await expect(main.getByRole("table", { name: "Drafts" })).toContainText("E2E November accrual");

  let dialog = await openClose(page, NOV);
  const blockers = dialog.getByRole("list", { name: "Close checklist" });
  await expect(blockers.getByText(/^\d+ source events? (is|are) not posted yet\.$/)).toBeVisible();
  await expect(blockers.getByText("1 draft journal is still unposted.", { exact: true })).toBeVisible();
  await expect(checklistRows(dialog).filter({ hasText: "1 draft journal is still unposted." })).toContainText("To do");
  await expect(blockers.getByRole("link", { name: "Money overview" })).toBeVisible();
  await expect(blockers.getByRole("link", { name: "Journals" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close period" })).toBeDisabled();
  await keepItOpen(page);

  // Clear them: post the events, delete the draft.
  await postNewEvents(page);
  await page.goto("/money/journals");
  await main.getByRole("table", { name: "Drafts" }).getByRole("link", { name: "E2E November accrual" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Edit draft journal" })).toBeVisible();
  await main.getByRole("button", { name: "Delete draft" }).click();
  await expect(page).toHaveURL(/\/money\/journals\/?$/);
  await expect(main.getByRole("table", { name: "Drafts" })).toHaveCount(0);

  dialog = await openClose(page, NOV);
  await expect(dialog.getByText("Nothing stops this period from closing.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close period" }).click();
  await expect(dialog.getByText(/^Closed by Farah Khan, /)).toBeVisible();
  await expect(dialog.getByRole("list", { name: "Close checklist" })).toHaveCount(0);
  await keepItOpen(page);
  const row = main.getByRole("row").filter({ hasText: NOV });
  await expect(row).toContainText("Closed");
  await expect(row.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
  await expect(row.getByRole("link", { name: "Checklist", exact: true })).toHaveCount(0);
  // Finance cannot reopen.
  await expect(row.getByRole("button", { name: "Reopen" })).toHaveCount(0);
  // December cannot close: it has not ended.
  dialog = await openClose(page, "co-sg-2026-09");
  await expect(dialog.getByRole("list", { name: "Close checklist" })).toContainText("co-sg-2026-09 has not ended; it ends on 2026-12-31.");
  await keepItOpen(page);

  // A back-dated manual journal into November is refused and nothing is posted.
  await fillManual(page, { memo: "E2E late November fix", date: BACK_DATED });
  await main.getByRole("button", { name: "Post journal" }).click();
  await expect(main.getByRole("alert")).toHaveText(`${NOV} is closed; nothing can be posted on ${BACK_DATED}.`);
  await expect(page).toHaveURL(/\/money\/journals\/manual\/?$/);

  // The founder reopens with a reason; a blank reason is not accepted.
  await switchTo(page, "Sujith");
  await page.goto("/money/periods");
  const reopenRow = main.getByRole("row").filter({ hasText: NOV });
  await reopenRow.getByRole("button", { name: "Reopen" }).click();
  const reopen = page.getByRole("dialog", { name: `Reopen ${NOV}?` });
  await expect(reopen.getByRole("button", { name: "Reopen period" })).toBeDisabled();
  await reopen.getByLabel("Your reason").fill("  ");
  await expect(reopen.getByRole("button", { name: "Reopen period" })).toBeDisabled();
  await reopen.getByLabel("Your reason").fill("Late supplier invoice for November");
  await reopen.getByRole("button", { name: "Reopen period" }).click();
  await expect(reopen).toBeHidden();
  await expect(reopenRow).toContainText("Open");
  await expect(reopenRow).toContainText("Late supplier invoice for November");
  await expect(reopenRow.getByRole("link", { name: "Checklist", exact: true })).toBeVisible();

  // Open again, the back-dated post goes through.
  await fillManual(page, { memo: "E2E late November fix", date: BACK_DATED });
  await main.getByRole("button", { name: "Post journal" }).click();
  await expect(page).toHaveURL(/\/money\/journals\/view\/?\?id=JE-SG-/);
  await expect(main.getByText(/^20 Nov/).first()).toBeVisible();

  // The close and the reopen are both in the audit trail.
  await page.goto("/settings/audit");
  const audit = main.getByRole("row").filter({ hasText: `money-periods · ${NOV} · update` });
  await expect(audit.filter({ hasText: "Farah Khan" })).toHaveCount(1);
  await expect(audit.filter({ hasText: "Sujith" })).toHaveCount(1);
});
