import { type Page } from "@playwright/test";
import { expect, signInAs, switchTo, test } from "./flow";
import { fillStable, postNewEvents } from "./money";

// E13.8 (ADR-176..183): invoice tolerance and duplicate numbers, a supplier credit note recorded on our notes, a credit applied to an
// invoice, a refund, an advance netted in a payment run, and the packing-list scan receipt. Records save first; their journals
// appear only after "Post new events" (ADR-183). The page clock stands at the app's day, 19 December 2026.

const TODAY = new Date("2026-12-19T10:00:00+05:30");

/** Returns and notes → "Record a supplier credit note": fills the form for `supplier` and returns the open dialog. */
async function openCreditNoteDialog(page: Page, supplier: string, ref: string, amount: string) {
  const main = page.getByRole("main");
  await page.goto("/buying/returns");
  await expect(main.getByRole("heading", { level: 1, name: "Returns and notes" })).toBeVisible();
  // The list has loaded when a seeded note shows.
  await expect(main.getByText("DN-000001")).toBeVisible();
  await main.getByRole("button", { name: "Record a supplier credit note" }).click();
  const dialog = page.getByRole("dialog", { name: "Record a supplier credit note" });
  await expect(dialog).toBeVisible();
  await expect(async () => {
    await dialog.getByLabel("Supplier", { exact: true }).selectOption({ label: supplier }, { timeout: 1_000 });
    await expect(dialog.getByLabel("Supplier", { exact: true })).toHaveValue(/.+/, { timeout: 500 });
  }).toPass();
  await fillStable(dialog.getByLabel("Supplier's credit note number"), ref);
  await fillStable(dialog.getByLabel("Amount", { exact: true }), amount);
  return dialog;
}

test("sourcing and finance: tolerance, duplicates, supplier credit notes, applied credit, refund, advance and a run that nets it", async ({ page }) => {
  test.setTimeout(540_000);
  await page.clock.install({ time: TODAY });
  const main = page.getByRole("main");

  // AC 1 + refusal 1. Sourcing records PackCraft PC-1010 on PO-IN-000210: 3,000 × ₹4.21 is ₹35.40 over, inside the ₹74.52 band.
  await signInAs(page, "Aditi Rao");
  await page.goto("/buying/invoices/new?po=po-in-000210");
  await expect(main.getByLabel("Quantity billed, line 1")).toHaveValue("3000");
  await fillStable(main.getByLabel("Number on their invoice"), "pc 0932"); // PackCraft already has PC-0932
  await main.getByRole("button", { name: "Save as draft" }).click();
  await expect(main.getByText("This supplier invoice number is already recorded.")).toBeVisible();
  await fillStable(main.getByLabel("Number on their invoice"), "PC-1010");
  await fillStable(main.getByLabel("Rate billed, line 1"), "4.21");
  await main.getByRole("button", { name: "Match it to the order" }).click();
  await expect(page).toHaveURL(/\/buying\/invoices\/view\?id=[^&]+$/);
  await expect(main.getByRole("heading", { level: 1 })).toContainText("PC-1010");
  await expect(main.getByRole("heading", { level: 1 })).toContainText("matches the order and the delivery");
  await expect(main.getByText("Accepted tolerance")).toBeVisible();
  await expect(main.getByText("Within the invoice tolerance: ₹35.40 of ₹74.52 allowed.")).toBeVisible();

  // AC 2 + refusal 2. The Shree credit note for ₹1,95,000.00 is refused; ₹1,95,300.00 agrees with DN-000001.
  let dialog = await openCreditNoteDialog(page, "Shree Textiles Surat", "ST-CN-0045", "195000");
  await dialog.getByRole("radio", { name: /DN-000001/ }).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("ST-CN-0045 is for ₹1,95,000.00; DN-000001 asks for ₹1,95,300.00. Record it only when the amounts agree.")).toBeVisible();
  await fillStable(dialog.getByLabel("Amount", { exact: true }), "195300");
  await expect(dialog.getByRole("radio", { name: /DN-000001 · ₹1,95,300.00 .* amounts agree/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("ST-CN-0045 recorded on DN-000001.")).toBeVisible();
  await expect(dialog).toBeHidden();

  // AC 4 (first half). The PackCraft credit note ₹991.20 is proposed against CNR-000001.
  dialog = await openCreditNoteDialog(page, "PackCraft Bhiwandi", "PC-CN-0077", "991.20");
  await dialog.getByRole("radio", { name: /CNR-000001/ }).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("PC-CN-0077 recorded on CNR-000001.")).toBeVisible();
  await expect(dialog).toBeHidden();

  // AC 5 + refusal 3. Finance records the advance on PO-SG-000001: €6,000 is more than the €5,044.50 left.
  await switchTo(page, "Farah Khan");
  await page.goto("/buying/purchase-orders/view?id=po-sg-000001");
  const card = main.getByLabel("Advance", { exact: true });
  await expect(card.getByText("30% advance · €5,044.50")).toBeVisible();
  await expect(card.getByText("paid €0.00 · left €5,044.50")).toBeVisible();
  await card.getByRole("button", { name: "Record an advance" }).click();
  const advance = page.getByRole("dialog", { name: "Record an advance" });
  await fillStable(advance.getByLabel(/Amount paid/), "6000");
  await advance.getByRole("button", { name: "Record the advance" }).click();
  await expect(advance.getByText("PO-SG-000001 has €5,044.50 of advance in its terms and €0.00 paid; €6,000.00 is more than the €5,044.50 left.")).toBeVisible();
  await fillStable(advance.getByLabel(/Amount paid/), "5044.50");
  await advance.getByRole("button", { name: "Record the advance" }).click();
  await expect(page.getByText("ADV-000001 recorded.")).toBeVisible();
  await expect(card.getByText("paid €5,044.50 · left €0.00")).toBeVisible();

  // AC 6. Sourcing records Valbiella TV-2026-881 for 300 × €31; finance approves it.
  await switchTo(page, "Aditi Rao");
  await page.goto("/buying/invoices/new?po=po-sg-000001");
  await expect(main.getByLabel("Quantity billed, line 1")).toHaveValue("300");
  await fillStable(main.getByLabel("Number on their invoice"), "TV-2026-881");
  await fillStable(main.getByLabel("Quantity billed, line 1"), "300");
  await fillStable(main.getByLabel("Rate billed, line 1"), "31");
  await main.getByRole("button", { name: "Match it to the order" }).click();
  await expect(page).toHaveURL(/\/buying\/invoices\/view\?id=[^&]+$/);
  await expect(main.getByRole("heading", { level: 1 })).toContainText("TV-2026-881");
  await expect(main.getByRole("heading", { level: 1 })).toContainText("matches the order and the delivery");
  const invoiceUrl = page.url();

  await switchTo(page, "Farah Khan");
  await page.goto(invoiceUrl);
  await expect(main.getByRole("heading", { level: 1 })).toContainText("TV-2026-881");
  await main.getByRole("button", { name: "Approve for payment" }).click();
  await expect(main.getByRole("heading", { level: 1 })).toContainText("is approved for payment");

  // AC 3 + 4 (second half). Post new events: the debit note, the credit note, the advance and the invoice reach the books.
  expect(await postNewEvents(page)).toBeGreaterThan(0);

  // AC 3. DN-000001 (₹1,95,300.00) applied to INV-000005 (₹4,85,100.00): Payments due shows ₹2,89,800.00.
  await page.goto("/money/payables");
  await expect(main.getByRole("heading", { level: 1, name: "Payables" })).toBeVisible();
  await main.getByRole("tab", { name: "Open credits" }).click();
  const creditsTable = main.getByRole("table", { name: "Open credits" });
  const dnRow = creditsTable.getByRole("row", { name: /DN-000001/ });
  await expect(dnRow).toContainText("195300.00 INR"); // money tables write "<n>.00 INR"
  await dnRow.getByRole("button", { name: "Apply to an invoice" }).click();
  const apply = page.getByRole("dialog", { name: "Apply DN-000001 to an invoice" });
  await expect(apply.getByRole("radio", { name: /INV-000005/ })).toBeVisible();
  await apply.getByRole("radio", { name: /INV-000005/ }).check();
  await apply.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("DN-000001 is applied.")).toBeVisible();
  await main.getByRole("tab", { name: "Payments due" }).click();
  await expect(main.getByText("₹4,85,100.00 less ₹1,95,300.00 credits = ₹2,89,800.00")).toBeVisible();

  // AC 4. The credited CNR-000001 (₹991.20) is an open credit; finance records its refund, then posts it.
  await main.getByRole("tab", { name: "Open credits" }).click();
  const cnrRow = main.getByRole("table", { name: "Open credits" }).getByRole("row", { name: /CNR-000001/ });
  await expect(cnrRow).toContainText("991.20 INR");
  await cnrRow.getByRole("button", { name: "Record a refund" }).click();
  const refund = page.getByRole("dialog", { name: "Record a refund of CNR-000001" });
  await refund.getByRole("button", { name: "Record refund" }).click();
  await expect(page.getByText("The refund of CNR-000001 is saved.")).toBeVisible();
  expect(await postNewEvents(page)).toBeGreaterThan(0);

  // AC 6 (run). An EUR run for the Valbiella invoice takes ADV-000001 along and nets €5,044.50 off €9,765.00 = €4,720.50.
  await page.goto("/money/payment-runs");
  const make = page.getByRole("dialog", { name: "Make a payment run" });
  await expect(async () => {
    if (!(await make.isVisible())) await main.getByRole("button", { name: "Make a payment run" }).click();
    await expect(make).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await make.getByRole("radio", { name: "EUR" }).click();
  const supplier = make.getByRole("group", { name: "Tessitura Valbiella" });
  await expect(supplier.getByText(/9765\.00 EUR/)).toBeVisible();
  await supplier.getByRole("checkbox", { name: /Invoice INV-\d+/ }).check();
  await make.getByRole("button", { name: "Save as draft" }).click();
  await expect(page).toHaveURL(/\/money\/payment-runs\/view\/?\?id=PMT-SG-\d+$/);
  const row = main.getByRole("row", { name: /Tessitura Valbiella/ });
  await expect(row).toContainText("ADV-000001");
  await expect(row).toContainText("4720.50 EUR");
});

test("warehouse: the ARR-000002 packing list is saved, nine cartons are scanned and 450 m is received", async ({ page }) => {
  test.setTimeout(240_000);
  await page.clock.install({ time: TODAY });
  const main = page.getByRole("main");
  const rows = Array.from({ length: 10 }, (_, i) => `R-${String(i + 1).padStart(2, "0")}, FAB-TWL-SAG, 50`).join("\n");

  await signInAs(page, "Rajesh Patil");
  await page.goto("/warehouse/arrivals/view?id=arr-seed-2");
  await expect(main.getByRole("heading", { level: 1, name: "ARR-000002" })).toBeVisible();
  const card = main.getByLabel("Packing list", { exact: true });
  const text = card.getByLabel(/Cartons: carton/);
  await expect(text).toBeVisible();

  // Eleven rows are refused and nothing is saved.
  await fillStable(text, `${rows}\nR-11, FAB-TWL-SAG, 50`);
  await card.getByRole("button", { name: "Save the packing list" }).click();
  await expect(card.getByText("The packing list has 11 cartons; ARR-000002 says 10.")).toBeVisible();
  await expect(card.getByRole("button", { name: "Receive the scanned cartons" })).toHaveCount(0);

  // Ten rows save.
  await fillStable(text, rows);
  await card.getByRole("button", { name: "Save the packing list" }).click();
  await expect(card.getByText("0 of 10 cartons")).toBeVisible();

  // Refusal 4: R-11 is not on the list. A second R-03 is refused. Nothing scanned yet gives its own sentence.
  const scan = card.getByLabel("Scan a carton");
  await card.getByRole("button", { name: "Receive the scanned cartons" }).click();
  await expect(card.getByText("Scan at least one carton.")).toBeVisible();
  await scan.fill("R-11");
  await scan.press("Enter");
  await expect(card.getByText("Carton R-11 is not on the packing list of ARR-000002.")).toBeVisible();
  for (let i = 1; i <= 9; i++) {
    await scan.fill(`r-0${i}`);
    await scan.press("Enter");
    await expect(card.getByText(`${i} of 10 cartons`)).toBeVisible();
  }
  await scan.fill("R-03");
  await scan.press("Enter");
  await expect(card.getByText("Carton R-03 is already scanned.")).toBeVisible();
  await expect(card.getByText("9 of 10 cartons")).toBeVisible();

  // Receive: a GRN for 450 m; the arrival shows Received and the card turns read-only.
  await card.getByRole("button", { name: "Receive the scanned cartons" }).click();
  await expect(page.getByText(/^GRN-\d+ posted: 9 of 10 cartons\. Not scanned: R-10\.$/)).toBeVisible();
  await expect(main.getByText("Waiting to receive")).toHaveCount(0);
  await expect(card.getByLabel("Scan a carton")).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Receive the scanned cartons" })).toHaveCount(0);
  await page.goto("/buying/purchase-orders/view?id=po-in-000213");
  await expect(main.getByText("Partly received").first()).toBeVisible();
  await expect(main.getByText("450 m at").first()).toBeVisible();
});
