import { readFileSync } from "node:fs";

import { type Page } from "@playwright/test";
import { expect, signInAs, switchTo, test } from "./flow";
import { amountOf, postNewEvents } from "./money";

// Plan S6.24 (Money e2e), flow 6: finance makes a payment run with a debit-note credit → cannot approve its own run → the founder
// approves → the bank CSV downloads once → marked paid, with the FX gain or loss posted. A supplier whose bank account nobody
// verified (Metro Trims) is refused.

const attentionItem = (page: Page, title: string | RegExp) => page.getByRole("main").getByRole("link").filter({ hasText: title });

test("6. payment run: unverified bank refused; credit taken off; maker cannot approve; founder approves; bank CSV once; paid with FX posted", async ({ page }) => {
  test.setTimeout(240_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  // Shree acknowledges debit note DN-000001, so it becomes an open credit.
  await page.goto("/buying/returns/view?id=ret-dn-1");
  await main.getByRole("button", { name: "Supplier acknowledged it" }).click();
  // E13.3 (FQ10): an acknowledged debit note is settled by a run, an applied credit or a refund, never by hand.
  await expect(main.getByText("Settled by a payment run, by applying it to an invoice, or by a refund (Money › Payables › Open credits).")).toBeVisible();
  await expect(main.getByRole("button", { name: "Mark as settled" })).toHaveCount(0);
  // Metro Trims (bank account not verified) gets an invoice approved for payment.
  await page.goto("/buying/invoices/view?id=inv-000006");
  await main.getByRole("button", { name: "Approve for payment" }).click();
  await expect(main.getByRole("button", { name: "Approve for payment" })).toHaveCount(0);

  await page.goto("/money/payment-runs");
  await expect(main.getByRole("heading", { level: 1, name: "Payment runs" })).toBeVisible();
  const make = main.getByRole("button", { name: "Make a payment run" });
  const dialog = page.getByRole("dialog", { name: "Make a payment run" });
  await expect(async () => {
    if (!(await dialog.isVisible())) await make.click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();
  const save = dialog.getByRole("button", { name: "Save as draft" });
  await expect(save).toBeDisabled();

  // 1. Metro's bank account is not verified: the run is refused and nothing is saved.
  const metro = dialog.getByRole("checkbox", { name: /^Invoice INV-000006 / });
  await metro.check();
  await save.click();
  await expect(dialog.getByRole("alert")).toHaveText("Metro Trims cannot be paid: its bank account is not verified.");
  await metro.uncheck();

  // 2. Shree: invoice INV-000005 less the credit DN-000001.
  const invoice = dialog.getByRole("checkbox", { name: /^Invoice INV-000005 / });
  const credit = dialog.getByRole("checkbox", { name: /^Credit DN-000001 / });
  await invoice.check();
  await credit.check();
  const labelAmount = async (re: RegExp) => amountOf(/([\d,.]+) INR$/.exec(((await dialog.getByText(re).textContent()) ?? "").trim())![1]!);
  const invTotal = await labelAmount(/^Invoice INV-000005 /);
  const creditTotal = await labelAmount(/^Credit DN-000001 /);
  expect(creditTotal).toBeGreaterThan(0);
  await save.click();
  await expect(page).toHaveURL(/\/money\/payment-runs\/view\/?\?id=PMT-SG-0005$/);
  await expect(main.getByRole("heading", { level: 1, name: "PMT-SG-0005" })).toBeVisible();
  const shree = main.getByRole("table", { name: "Suppliers in this run" }).getByRole("row").filter({ hasText: "Shree Textiles Surat" });
  await expect(shree).toContainText("INV-000005");
  await expect(shree).toContainText("DN-000001");
  await expect(shree).toContainText(`${(invTotal - creditTotal).toFixed(2)} INR`);
  await expect(shree).toContainText("PMT-SG-0005-1");

  // 3. The maker cannot approve their own run.
  await expect(main.getByText("Waiting for someone else to approve")).toBeVisible();
  await expect(main.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Download bank list (CSV)" })).toHaveCount(0);

  // The Money overview counts it as awaiting approval in the Singapore book (SG pays every supplier).
  const awaiting = async (sg: number) => {
    await page.goto("/money");
    await expect(main.getByRole("region", { name: "ENZI Singapore book" })).toContainText(new RegExp(`Runs awaiting approval\\s*${sg}\\s*Open periods`));
    await expect(main.getByRole("region", { name: "ENZI India book" })).toContainText(/Runs awaiting approval\s*0\s*Open periods/);
  };
  await awaiting(1);

  // Mark paid needs the invoice and the note in the books.
  await postNewEvents(page);

  // 4. The founder has it on Needs attention, and approves.
  await switchTo(page, "Sujith");
  await page.goto("/needs-attention");
  await expect(attentionItem(page, "Approve payment run PMT-SG-0005")).toHaveCount(1);
  await page.goto("/money/payment-runs/view?id=PMT-SG-0005");
  await main.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(main.getByText("Approved", { exact: true }).first()).toBeVisible();
  await expect(main.getByText("Approved by", { exact: true })).toBeVisible();
  await awaiting(0);

  // 5. Finance downloads the bank list, once.
  await switchTo(page, "Farah Khan");
  await page.goto("/money/payment-runs/view?id=PMT-SG-0005");
  const bank = main.getByRole("button", { name: "Download bank list (CSV)" });
  const [download] = await Promise.all([page.waitForEvent("download"), bank.click()]);
  expect(download.suggestedFilename()).toBe("PMT-SG-0005.csv");
  const csv = readFileSync((await download.path())!, "utf8");
  expect(csv.split(/\r?\n/)[0]).toBe("Payee,Account name,Account no,IFSC/SWIFT,Amount,Currency,Reference");
  expect(csv).toContain("Shree Textiles Surat");
  expect(csv).toContain(`${(invTotal - creditTotal).toFixed(2)},INR,PMT-SG-0005-1`);
  expect(csv).not.toContain("Metro Trims");
  await expect(main.getByText("Bank list made", { exact: true }).first()).toBeVisible();
  await expect(bank).toHaveCount(0);
  await page.reload();
  await expect(main.getByRole("heading", { level: 1, name: "PMT-SG-0005" })).toBeVisible();
  await expect(main.getByText(/^Generated by /)).toBeVisible();
  await expect(main.getByRole("button", { name: "Download bank list (CSV)" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Cancel run" })).toHaveCount(0);

  // 6. Mark paid: the payment journal carries the exchange difference.
  await main.getByRole("button", { name: "Mark paid" }).click();
  const paid = page.getByRole("dialog", { name: "Mark PMT-SG-0005 paid?" });
  await paid.getByRole("button", { name: "Mark paid" }).click();
  await expect(paid).toBeHidden();
  await expect(main.getByText("Paid", { exact: true }).first()).toBeVisible();
  await expect(main.getByText("Paid on", { exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: "Mark paid" })).toHaveCount(0);

  await page.goto("/money/journals");
  await main.getByRole("searchbox", { name: "Search the table" }).or(main.getByLabel("Search the table")).first().fill("Payment PMT-SG-0005");
  const journal = main.getByRole("table", { name: "Posted journals, newest first" }).getByRole("link", { name: /^JE-SG-2627-/ });
  await expect(journal).toHaveCount(1);
  await journal.click();
  await expect(main.getByText("Payment PMT-SG-0005 to sup-shree").first()).toBeVisible();
  const lines = main.getByRole("table", { name: "Journal lines" });
  await expect(lines.getByRole("row").filter({ hasText: "2000 Trade payables" })).toContainText("INR");
  await expect(lines.getByRole("row").filter({ hasText: "1100 Bank" })).toBeVisible();
  await expect(lines.getByRole("row").filter({ hasText: /^(6900 Exchange loss|4900 Exchange gain)/ })).toHaveCount(1);

  // The invoice is paid and the note settled.
  await page.goto("/buying/invoices/view?id=inv-000005");
  await expect(main.getByRole("heading", { level: 1 })).toContainText("paid");
  await page.goto("/buying/returns/view?id=ret-dn-1");
  await expect(main.getByRole("button", { name: "Mark as settled" })).toHaveCount(0);
  await expect(main.getByText("Settled", { exact: true }).first()).toBeVisible();
});
