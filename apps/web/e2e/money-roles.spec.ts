import { expect, pick, signInAs, switchTo, test } from "./flow";
import { fillStable } from "./money";

// Plan S6.24 (Money e2e), flow 10: the auditor reads every Money screen and can change nothing; the audit trail has a row for
// what finance did, which the auditor can read.

test("10a. the auditor sees the Money screens read-only: no post, reverse, close, reopen, pay, landed-cost, confirm, deposit or import control", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  await signInAs(page, "Anil Mehta");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Money" })).toBeVisible();

  await page.goto("/money");
  await expect(main.getByRole("heading", { level: 1, name: "Money overview" })).toBeVisible();
  await expect(main.getByText("Only finance or the founder can post.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Post new events" })).toBeDisabled();

  await page.goto("/money/journals");
  await expect(main.getByRole("heading", { level: 1, name: "Journals" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Trial balance" })).toBeVisible();
  await expect(main.getByRole("link", { name: "New manual journal" })).toHaveCount(0);
  await page.goto("/money/journals/manual");
  await expect(main.getByText("You can view this but not change it.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Post journal" })).toHaveCount(0);
  await page.goto("/money/journals/trial-balance");
  await expect(main.getByRole("heading", { level: 1, name: "Trial balance" })).toBeVisible();

  await page.goto("/money/periods");
  await expect(main.getByRole("heading", { level: 1, name: "Periods" })).toBeVisible();
  await expect(main.getByRole("row").filter({ hasText: "co-sg-2026-08" })).toContainText("Open");
  await expect(main.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
  // E9.5: the Close button became a "Checklist" link; the auditor has neither.
  await expect(main.getByRole("link", { name: "Checklist", exact: true })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Reopen", exact: true })).toHaveCount(0);
  // Opened by URL, the checklist page reads but offers no Close period.
  await page.goto("/money/periods/view?id=co-sg-2026-08");
  await expect(main.getByRole("heading", { level: 1, name: "Month close: Nov 2026" })).toBeVisible();
  await expect(main.getByRole("list", { name: "Close checklist" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Close period" })).toHaveCount(0);

  await page.goto("/money/payment-runs");
  await expect(main.getByRole("heading", { level: 1, name: "Payment runs" })).toBeVisible();
  await expect(main.getByRole("link", { name: "PMT-SG-0001" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Make a payment run" })).toHaveCount(0);
  await page.goto("/money/payment-runs/view?id=PMT-SG-0001");
  await expect(main.getByRole("heading", { level: 1, name: "PMT-SG-0001" })).toBeVisible();
  for (const name of ["Approve", "Download bank list (CSV)", "Mark paid", "Cancel run"]) await expect(main.getByRole("button", { name, exact: true })).toHaveCount(0);

  await page.goto("/money/landed-costs");
  await expect(main.getByRole("heading", { level: 1, name: "Landed cost" })).toBeVisible();
  await expect(main.getByRole("link", { name: "New landed cost" })).toHaveCount(0);
  await page.goto("/money/landed-costs/view?id=lc-000002");
  await expect(main.getByRole("heading", { level: 1, name: "LC-000002" })).toBeVisible();
  await expect(main.getByText("You can view this but not change it.", { exact: false })).toBeVisible();
  await expect(main.getByRole("button", { name: "Save as draft" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Post to the books" })).toHaveCount(0);
  await expect(main.getByLabel("Amount 1")).toBeDisabled();
  await page.goto("/money/landed-costs/new?receipt=rcp-000019");
  await expect(main.getByText("You can view this but not change it.")).toBeVisible();

  await page.goto("/money/intercompany");
  await expect(main.getByRole("heading", { level: 1, name: "Intercompany" })).toBeVisible();
  await expect(main.getByText("Placeholder – adviser to confirm")).toBeVisible();
  await expect(main.getByRole("button", { name: "Confirm with adviser" })).toHaveCount(0);

  await page.goto("/money/store-money");
  await expect(main.getByRole("heading", { level: 1, name: "Store money" })).toBeVisible();
  await expect(main.getByRole("table", { name: "Closed till sessions by store and day" })).toBeVisible();
  for (const name of ["Record bank deposit", "Load demo settlement file", "Import settlement", "Post matched rows"]) await expect(main.getByRole("button", { name })).toHaveCount(0);
  await expect(main.getByLabel("Settlement file (CSV)")).toHaveCount(0);

  await page.goto("/money/books");
  await main.getByRole("link", { name: "ENZI Singapore" }).click();
  await expect(main.getByRole("table", { name: "Book settings" })).toBeVisible();
  await expect(main.getByRole("button", { name: /confirm|edit|save|change/i })).toHaveCount(0);

  await page.goto("/money/reports?report=liabilities");
  await expect(main.getByText("Store credit (2400)")).toBeVisible();

  await page.goto("/reports");
  await expect(main.locator('[aria-label="Monthly P&L pack"]')).toBeVisible();
  await expect(main.getByRole("button", { name: "Run now (demo)" })).toHaveCount(0);
});

test("10b. finance's manual journal and its reversal each write an audit row the auditor can read; a store manager cannot open the trail", async ({ page }) => {
  test.setTimeout(150_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  await page.goto("/money/journals/manual");
  await expect(main.getByRole("heading", { level: 1, name: "New manual journal" })).toBeVisible();
  await fillStable(main.getByLabel("Memo", { exact: true }), "E2E audit check");
  await pick(page, "Account 1", "6200 Cash over/short");
  await fillStable(main.locator("#mj-amt-0"), "12.5");
  await pick(page, "Account 2", "1100 Bank");
  await pick(page, main.locator("#mj-side-1"), "Credit");
  await fillStable(main.locator("#mj-amt-1"), "12.5");
  await main.getByRole("button", { name: "Post journal" }).click();
  await expect(page).toHaveURL(/\/money\/journals\/view\/?\?id=JE-SG-/);
  const original = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  await main.getByRole("button", { name: "Reverse", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Reverse ${original}?` });
  await dialog.getByLabel("Your reason").fill("Audit trail check");
  await dialog.getByRole("button", { name: "Reverse journal" }).click();
  await expect(page).toHaveURL(new RegExp(`/money/journals/view/?\\?id=(?!${original}$)JE-SG-`));
  const reversal = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();

  // The auditor reads both rows, attributed to finance, narrowed to journals.
  await switchTo(page, "Anil Mehta");
  await page.goto("/settings/audit");
  await expect(main.getByRole("heading", { level: 1, name: "Audit trail" })).toBeVisible();
  await pick(page, "Record type", "money-journals");
  for (const n of [original, reversal]) {
    const row = main.getByRole("row").filter({ hasText: `money-journals · ${n} · create` });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Farah Khan");
  }
  // The auditor still cannot reverse it.
  await page.goto(`/money/journals/view?id=${original}`);
  await expect(main.getByRole("heading", { level: 1, name: original })).toBeVisible();
  await expect(main.getByRole("button", { name: "Reverse", exact: true })).toHaveCount(0);

  await switchTo(page, "Priya Nair");
  await page.goto("/settings/audit");
  await expect(main.getByText("You cannot open the audit trail.")).toBeVisible();
});
