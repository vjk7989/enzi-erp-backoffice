import { readFileSync } from "node:fs";

import { type Locator, type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";
import { rowWith } from "./making";
import { fillStable, postNewEvents } from "./money";

// Epic E20 (docs/bmad/epics/e20-tds.md, E20.9): TDS fixed at approval, posted, listed for the quarter and taken off what a
// payment run pays, for a supplier invoice (194C), an invoice under the 194Q threshold and a jobber bill. The page clock
// stands at 22 December 2026.

const TODAY = new Date("2026-12-22T10:00:00+05:30");

/** Opens a dialog from a button, clicking again until it shows (a click before hydration does nothing). */
async function openDialog(page: Page, button: Locator, name: string) {
  const dialog = page.getByRole("dialog", { name });
  await expect(async () => {
    if (!(await dialog.isVisible())) await button.click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return dialog;
}

/** Finance makes the INR run of one document; the founder approves; finance takes the bank list; the founder marks it paid. */
async function payInRun(page: Page, number: string, sentence: string, csvAmount: string) {
  const main = page.getByRole("main");
  await page.goto("/money/payment-runs");
  const make = await openDialog(page, main.getByRole("button", { name: "Make a payment run" }), "Make a payment run");
  await make.getByRole("radio", { name: "INR" }).click();
  const tick = make.getByRole("checkbox", { name: new RegExp(`^${number.startsWith("JB-") ? "Jobber bill" : "Invoice"} ${number} `) });
  await expect(tick).toHaveAccessibleName(new RegExp(sentence.replace(/[.]/g, "\\.")));
  await tick.check();
  await make.getByRole("button", { name: "Save as draft" }).click();
  await expect(page).toHaveURL(/\/money\/payment-runs\/view\/?\?id=PMT-SG-\d+$/);
  const run = main.getByRole("table", { name: "Suppliers in this run" });
  await expect(run).toContainText(`${number}: ${sentence}`);

  await switchTo(page, "Sujith");
  await main.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(main.getByText("Approved by", { exact: true })).toBeVisible();

  await switchTo(page, "Farah Khan");
  const [download] = await Promise.all([page.waitForEvent("download"), main.getByRole("button", { name: "Download bank list (CSV)" }).click()]);
  expect(readFileSync((await download.path())!, "utf8")).toContain(`${csvAmount},INR,`);

  const paid = await openDialog(page, main.getByRole("button", { name: "Mark paid" }), `Mark ${/PMT-SG-\d+/.exec(page.url())![0]} paid?`);
  await paid.getByRole("button", { name: "Mark paid" }).click();
  await expect(paid).toBeHidden();
  await expect(main.getByText("Paid on", { exact: true })).toBeVisible();
}

test("194C invoice: TDS at approval, posted, on the quarter list, and the run pays the net", async ({ page }) => {
  test.setTimeout(300_000);
  await page.clock.install({ time: TODAY });
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  await page.goto("/buying/suppliers/view?id=sup-kavya");
  await expect(main.getByText("TDS section", { exact: true })).toBeVisible();
  await expect(main.getByText(/^194C Job work and contracts/)).toBeVisible();

  await page.goto("/buying/invoices/view?id=inv-000007");
  await main.getByRole("button", { name: "Approve for payment" }).click();
  await expect(main.getByText("TDS", { exact: true })).toBeVisible();
  await expect(main.getByText("₹5,040", { exact: true })).toBeVisible();
  await expect(main.getByText("194C at 2 %: ₹2,52,000 is over ₹30,000 in one bill.")).toBeVisible();

  await postNewEvents(page);

  await page.goto("/money/payables");
  await main.getByRole("link", { name: "TDS payable" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "TDS payable" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Quarter" })).toHaveText("Q3 2026-27 (Oct–Dec)");
  const row = main.getByRole("row").filter({ hasText: "INV-000007" });
  await expect(row.getByRole("cell")).toHaveText(["22 Dec", "INV-000007", "Kavya Apparels Tiruppur", "AAACK5678D", "194C Job work and contracts", "2 %", "₹2,52,000", "₹5,040", "Yes", "07 Jan 2027"]);
  await expect(main.getByText("1 deduction · ₹5,040 TDS")).toBeVisible();

  await payInRun(page, "INV-000007", "₹2,64,600.00 less TDS ₹5,040.00 = ₹2,59,560.00", "259560.00");
  await page.goto("/buying/invoices/view?id=inv-000007");
  await expect(main.getByRole("heading", { level: 1 })).toContainText("is paid");
});

test("194Q invoice under the threshold: nothing deducted, not on the list", async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.install({ time: TODAY });
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  await page.goto("/buying/invoices/view?id=inv-000001");
  const accept = await openDialog(page, main.getByRole("button", { name: "Approve and accept the difference" }), "Accept the difference?");
  await fillStable(accept.getByLabel("Why is the difference accepted?"), "Agreed with the mill");
  await accept.getByRole("button", { name: "Approve it" }).click();
  await expect(main.getByText("194Q: ₹11,10,900 bought from Shree Textiles Surat this year, under ₹50,00,000; nothing deducted.")).toBeVisible();

  await page.goto("/money/tds");
  await expect(main.getByText("No TDS deducted in Q3 2026-27 (Oct–Dec).")).toBeVisible();
});

test("jobber bill: TDS at approval, posted, paid net in a run, and shown as Paid", async ({ page }) => {
  test.setTimeout(360_000);
  await page.clock.install({ time: TODAY });
  const main = page.getByRole("main");

  // Sourcing sends 700 cut pieces to Threadline at ₹60 and takes them all back.
  await signInAs(page, "Aditi Rao");
  await page.goto("/making/production-orders/new");
  await pick(page, "Job-work order line", /^PO-IN-000222 · /);
  await pick(page, "Stage list", /^With embroidery/);
  await pick(page, "Made for", "Stock");
  for (const [s, p] of Object.entries({ XS: "0", S: "1", M: "2", L: "2", XL: "1", XXL: "0" })) await main.getByLabel(`${s} parts`, { exact: true }).fill(p);
  await main.getByRole("button", { name: "Plan production", exact: true }).click();
  await expect(page).toHaveURL(/\/making\/production-orders\/view\/?\?id=/);
  const cut = await openDialog(page, main.getByRole("button", { name: "Report progress" }), "Report progress");
  await pick(page, cut.getByRole("combobox", { name: "Stage" }), "Cut");
  await cut.getByLabel("In", { exact: true }).fill("700");
  await cut.getByLabel("Good", { exact: true }).fill("700");
  await cut.getByLabel("Rejected", { exact: true }).fill("0");
  await cut.getByRole("button", { name: "Save report" }).click();
  await expect(cut).toBeHidden();
  const send = await openDialog(page, main.getByRole("button", { name: "Send embroidery pieces to a jobber" }), "Send embroidery pieces");
  await pick(page, send.getByRole("combobox", { name: "Jobber" }), "Threadline Embroidery Tiruppur");
  await fillStable(send.getByLabel("Pieces to send"), "700");
  await fillStable(send.getByLabel("Rate per piece (₹)"), "60");
  await send.getByRole("button", { name: "Send", exact: true }).click();
  await expect(send).toBeHidden();
  const receive = await openDialog(page, main.getByRole("button", { name: "Receive JWC-000001" }), "Receive JWC-000001");
  await fillStable(receive.getByLabel("Good pieces"), "700");
  await fillStable(receive.getByLabel("Rejected pieces"), "0");
  await receive.getByRole("button", { name: "Save", exact: true }).click();
  await expect(receive).toBeHidden();

  // Finance records and approves the bill: 2 % of ₹42,000.
  await switchTo(page, "Farah Khan");
  await page.goto("/buying/jobber-bills");
  const tick = main.getByRole("table", { name: "Not billed yet" }).getByRole("checkbox", { name: "Select JWC-000001" });
  await expect(async () => {
    if (!(await tick.isChecked())) await tick.click();
    await expect(tick).toBeChecked({ timeout: 1_000 });
  }).toPass();
  const record = await openDialog(page, main.getByRole("button", { name: "Record bill" }), "Record a jobber bill");
  await fillStable(record.getByLabel("Jobber's bill number"), "TE/201");
  await record.getByRole("button", { name: "Record bill" }).click();
  await expect(record).toBeHidden();
  const bills = main.getByRole("table", { name: "Jobber bills" });
  const bill = rowWith(page, bills, "JB-000001");
  await main.getByRole("button", { name: "Approve JB-000001" }).click();
  await expect(bill).toContainText("Approved");
  await expect(bill).toContainText("₹840.00");

  await postNewEvents(page);
  await payInRun(page, "JB-000001", "₹44,100.00 less TDS ₹840.00 = ₹43,260.00", "43260.00");

  await page.goto("/buying/jobber-bills");
  await expect(bill).toContainText("Paid");
});
