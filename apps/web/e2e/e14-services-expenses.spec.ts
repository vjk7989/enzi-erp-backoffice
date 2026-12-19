import { type Page } from "@playwright/test";
import { currentStep, expect, localDate, pick, signInAs, switchTo, test, viewRe } from "./flow";
import { fillStable, postNewEvents } from "./money";

// E14.5 (ADR-169..172): a service order, confirmed done in parts, invoiced, approved and posted to the expense account;
// a bill without a PO; a direct expense that posts at once; three refusals.

/** Fills and sends a service order: `qty` × Packaging design at ₹40,000 with 18 % GST from PackCraft Bhiwandi. */
async function raiseServiceOrder(page: Page, qty: number, purpose: string) {
  const main = page.getByRole("main");
  await page.goto("/buying/purchase-orders/new?kind=service");
  await expect(main.getByRole("heading", { level: 1, name: "New service order" })).toBeVisible();
  await pick(page, "Supplier", /^PackCraft Bhiwandi/);
  await pick(page, "Deliver to", "Bhiwandi warehouse");
  await fillStable(main.getByLabel("What it is for"), purpose);
  await pick(page, "Material, line 1", /Packaging design/);
  await fillStable(main.getByLabel("Quantity, line 1"), String(qty));
  await fillStable(main.getByLabel("Rate, line 1"), "40000");
  await fillStable(main.getByLabel("Tax percent, line 1"), "18");
  await fillStable(main.getByLabel("Due date, line 1"), localDate(30));
  await main.getByRole("button", { name: "Save and send" }).click();
  await expect(page).toHaveURL(viewRe("purchase-orders"));
}

/** Opens "Confirm done" on the order in view and enters `qty` for line 1. */
async function openConfirmDone(page: Page, qty: string) {
  await page.getByRole("main").getByRole("button", { name: "Confirm done" }).click();
  const dialog = page.getByRole("dialog", { name: "Confirm done" });
  await fillStable(dialog.locator("#done-qty-0"), qty);
  return dialog;
}

test("a service order is confirmed done in parts, invoiced, approved and posted to 6410; a bill without a PO and a direct expense follow", async ({ page }) => {
  test.setTimeout(420_000);
  const main = page.getByRole("main");

  // 1. Sourcing raises 3 × ₹40,000 at 18 %: ₹1,41,600, under the ₹2 lakh rule, so it goes out at once.
  await signInAs(page, "Aditi Rao");
  await raiseServiceOrder(page, 3, "E2E packaging design");
  await expect(main.getByText("Sent", { exact: true }).first()).toBeVisible();
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(main.getByRole("link", { name: "Record a delivery" })).toHaveCount(0);

  // 2. Sourcing confirms 2 done: "Partly done".
  const dialog = await openConfirmDone(page, "2");
  await dialog.getByRole("button", { name: "Confirm done" }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByText("Partly done").first()).toBeVisible();
  await expect(main.getByText("Confirmed done: 2 of 3 on line 1")).toBeVisible();

  // 3. Sourcing records the invoice for the 2 done: it matches.
  await main.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Record an invoice" }).click();
  await expect(main.getByLabel("Quantity billed, line 1")).toHaveValue("2");
  await fillStable(main.getByLabel("Number on their invoice"), "PC/2627/0388");
  await expect(main.getByText("This agrees with the order and the delivery.")).toBeVisible();
  await main.getByRole("button", { name: "Match it to the order" }).click();
  await expect(page).toHaveURL(/\/buying\/invoices\/view\?id=[^&]+$/);
  await expect(main.getByRole("heading", { level: 1 })).toContainText("PC/2627/0388");
  const invoiceUrl = page.url();
  const invoiceNo = (await main.getByText(/^INV-\d{6}$/).first().textContent())!;

  // 4. Finance approves it, posts new events, and the journal shows the 6410 entry.
  await switchTo(page, "Farah Khan");
  await page.goto(invoiceUrl);
  await main.getByRole("button", { name: "Approve for payment" }).click();
  await expect(main.getByRole("heading", { level: 1 })).toContainText("is approved for payment");
  expect(await postNewEvents(page)).toBeGreaterThan(0);
  await page.goto("/money/journals");
  const mine = main.getByRole("row").filter({ hasText: `${invoiceNo} approved` }).filter({ hasNotText: "paid by Singapore" });
  await mine.first().getByRole("link").first().click();
  await expect(main.getByRole("row").filter({ hasText: "6410" })).toContainText("80000.00");
  await expect(main.getByRole("row").filter({ hasText: "1400" })).toContainText("14400.00");

  // 5. Sourcing records PackCraft's bill PC/2627/0412 for ₹70,800 without a PO: it is matched.
  await switchTo(page, "Aditi Rao");
  await page.goto("/buying/invoices");
  await main.getByRole("link", { name: "Bill without a PO" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Bill without a PO" })).toBeVisible();
  await pick(page, "Supplier", /^PackCraft Bhiwandi/);
  await fillStable(main.getByLabel("Number on their bill"), "PC/2627/0412");
  await pick(page, "Service", /Packaging design/);
  await fillStable(main.getByLabel("Quantity"), "1");
  await fillStable(main.getByLabel("Rate"), "60000");
  await expect(main.getByText("₹70,800")).toBeVisible();
  await main.getByRole("button", { name: "Record bill" }).click();
  await expect(page).toHaveURL(/\/buying\/invoices\/view\?id=[^&]+$/);
  await expect(main.getByRole("heading", { level: 1 })).toContainText("PC/2627/0412");
  await expect(currentStep(page)).toHaveText("Matched");

  // 6. Finance records the Studio Lumen expense from Payables › Direct expenses; it posts at once.
  await switchTo(page, "Farah Khan");
  await page.goto("/money/payables");
  await main.getByRole("link", { name: "Direct expenses" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Direct expenses" })).toBeVisible();
  await main.getByRole("link", { name: "Record an expense" }).click();
  await fillStable(main.getByLabel("Paid to"), "Studio Lumen");
  await fillStable(main.getByLabel("Date"), localDate(0));
  await pick(page, "Account", /^6410/);
  await fillStable(main.getByLabel("What for"), "Lookbook shoot");
  await fillStable(main.getByLabel("Amount before GST"), "45000");
  await pick(page, "GST %", "18");
  await main.getByRole("button", { name: "Record and post" }).click();
  await expect(page).toHaveURL(/\/money\/expenses\/view\?id=exp-in-000001$/);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("EXP-IN-000001 · Studio Lumen");
  for (const figure of ["₹45,000.00", "₹8,100.00", "₹53,100.00"]) await expect(main.getByText(figure).first()).toBeVisible();
  await expect(main.getByText("Posted", { exact: true })).toBeVisible();
  await expect(main.getByText("Reverse it in Money › Journals to correct it.")).toBeVisible();
});

test("refusals: 4 of 3 confirmed done, a ₹1,69,500 bill without a PO, and an expense with no payee", async ({ page }) => {
  test.setTimeout(240_000);
  const main = page.getByRole("main");

  // Confirm 4 of 3 on a fresh service order.
  await signInAs(page, "Aditi Rao");
  await raiseServiceOrder(page, 3, "E2E over-confirm");
  const dialog = await openConfirmDone(page, "4");
  await dialog.getByRole("button", { name: "Confirm done" }).click();
  await expect(dialog.getByText("Line 1: 4 done is more than the 3 ordered.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(currentStep(page)).toHaveText("Sent");

  // ₹1,69,500 + 18 % = ₹2,00,010: over the ₹2 lakh rule, so it needs a service order.
  await page.goto("/buying/invoices/bill");
  await pick(page, "Supplier", /^PackCraft Bhiwandi/);
  await fillStable(main.getByLabel("Number on their bill"), "PC/2627/0500");
  await pick(page, "Service", /Packaging design/);
  await fillStable(main.getByLabel("Quantity"), "1");
  await fillStable(main.getByLabel("Rate"), "169500");
  await main.getByRole("button", { name: "Record bill" }).click();
  await expect(main.getByText("This bill comes to ₹2,00,010 with GST, which needs approval (founder). Raise a service order and send it for approval instead.")).toBeVisible();
  await expect(page).toHaveURL(/\/buying\/invoices\/bill\/?$/);

  // An expense with no payee.
  await switchTo(page, "Farah Khan");
  await page.goto("/money/expenses/new");
  await pick(page, "Account", /^6410/);
  await fillStable(main.getByLabel("What for"), "Lookbook shoot");
  await fillStable(main.getByLabel("Amount before GST"), "1000");
  await main.getByRole("button", { name: "Record and post" }).click();
  await expect(main.getByRole("alert")).toHaveText("Say who was paid.");
  await expect(page).toHaveURL(/\/money\/expenses\/new\/?$/);
});
