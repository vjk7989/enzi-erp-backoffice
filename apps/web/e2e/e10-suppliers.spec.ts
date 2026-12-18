import { expect, localDate, pick, signInAs, switchTo, test } from "./flow";

// E10.5 (ADR-075): a new supplier is onboarded (checklist, second-person bank check, founder approval); the MSME pay-by limit and
// the scorecard columns show; four refusals.

const NAME = "Loomline Knits Ludhiana";
const WAITING = `${NAME} is waiting for approval. The founder approves new suppliers before their first order.`;

async function fillPoFor(page: import("@playwright/test").Page) {
  const main = page.getByRole("main");
  await page.goto("/buying/purchase-orders/new");
  await pick(page, "Supplier", new RegExp(`^${NAME}`));
  await pick(page, "Deliver to", "Bhiwandi warehouse");
  await pick(page, "Material, line 1", /^PKG-CTN-5PLY/);
  await main.getByLabel("Quantity, line 1").fill("200");
  await main.getByLabel("Rate, line 1").fill("40");
  await main.getByLabel("Due date, line 1").fill(localDate(20));
}

test("a new supplier waits for the founder: no order until the bank is verified and the supplier is approved", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");

  // 1. Sourcing adds the supplier; an Udyam number of the wrong shape is refused first.
  await page.goto("/buying/suppliers/new");
  await expect(main.getByRole("heading", { level: 1, name: "New supplier" })).toBeVisible();
  await expect(async () => {
    await main.getByLabel("Supplier name").fill(NAME);
    await expect(main.getByLabel("Supplier name")).toHaveValue(NAME, { timeout: 500 });
  }).toPass();
  await main.getByLabel("Country").fill("India");
  await main.getByLabel("Payment terms").fill("Net 30 days");
  await main.getByLabel("Main contact").fill("Harpreet Singh");
  await main.getByLabel("Contact phone 1").fill("+91 98765 43210");
  await main.getByLabel("GSTIN").fill("03AAAFL1234A1Z5");
  await main.getByLabel("PAN").fill("AAAFL1234A");
  await pick(page, "MSME status", "Micro");
  await main.getByLabel("Udyam number").fill("UDYAM-MH-19-12345");
  await main.getByLabel("Bank account name").fill(NAME);
  await main.getByLabel("Bank account number").fill("50200012345678");
  await main.getByLabel("IFSC").fill("HDFC0001234");
  await main.getByRole("button", { name: "Save supplier" }).click();
  await expect(main.getByText("Enter a Udyam number like UDYAM-MH-19-0012345.")).toBeVisible();
  await expect(page).toHaveURL(/\/buying\/suppliers\/new\/?$/);
  await main.getByLabel("Udyam number").fill("UDYAM-PB-03-0004321");
  await main.getByRole("button", { name: "Save supplier" }).click();
  await expect(page).toHaveURL(/\/buying\/suppliers\/view\?id=[^&]+$/);
  const detailUrl = page.url();

  // The detail shows the onboarding card: awaiting approval, bank not yet verified by a second person.
  await expect(main.getByRole("heading", { level: 1 })).toContainText(NAME);
  await expect(main.getByText("Awaiting approval").first()).toBeVisible();
  await expect(main.getByRole("listitem").filter({ hasText: "Bank verified by a second person" })).toContainText("Missing");

  // 2. A new order for them is refused with the waiting sentence.
  await fillPoFor(page);
  await main.getByRole("button", { name: "Save and send" }).click();
  await expect(main.getByRole("alert").filter({ hasText: WAITING })).toBeVisible();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/new$/);

  // 3. Finance verifies the bank.
  await switchTo(page, "Farah Khan");
  await page.goto(detailUrl);
  await main.getByRole("button", { name: "Verify bank details" }).click();
  await expect(main.getByText(/^Verified by Farah Khan/)).toBeVisible();
  await expect(main.getByRole("listitem").filter({ hasText: "Bank verified by a second person" })).toContainText("Done");

  // 4. The founder approves; the order now saves.
  await switchTo(page, "Sujith");
  await page.goto(detailUrl);
  await main.getByRole("button", { name: "Approve supplier" }).click();
  await expect(page.getByText(`${NAME} is approved. Orders can be raised now.`)).toBeVisible();
  await expect(main.getByRole("button", { name: "Approve supplier" })).toBeHidden();

  await fillPoFor(page);
  await main.getByRole("button", { name: "Save and send" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\?id=[^&]+$/);
});

test("approving a supplier whose bank is not verified is refused with the first gap", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/buying/suppliers/new");
  await expect(async () => {
    await main.getByLabel("Supplier name").fill("Kaveri Looms Erode");
    await expect(main.getByLabel("Supplier name")).toHaveValue("Kaveri Looms Erode", { timeout: 500 });
  }).toPass();
  await main.getByLabel("Country").fill("India");
  await main.getByLabel("Payment terms").fill("Net 30 days");
  await main.getByLabel("Main contact").fill("Selvi");
  await main.getByLabel("Contact phone 1").fill("+91 90000 11111");
  await main.getByLabel("GSTIN").fill("33AAAFK1234A1Z5");
  await main.getByLabel("PAN").fill("AAAFK1234A");
  await pick(page, "MSME status", "Not an MSME");
  await main.getByLabel("Bank account name").fill("Kaveri Looms Erode");
  await main.getByLabel("Bank account number").fill("60100012345678");
  await main.getByLabel("IFSC").fill("ICIC0001234");
  await main.getByRole("button", { name: "Save supplier" }).click();
  await expect(page).toHaveURL(/\/buying\/suppliers\/view\?id=[^&]+$/);

  await switchTo(page, "Sujith");
  await main.getByRole("button", { name: "Approve supplier" }).click();
  await expect(main.getByRole("alert").filter({ hasText: "Finish the checklist first. Have a second person verify their bank details." })).toBeVisible();
  await expect(main.getByText("Awaiting approval").first()).toBeVisible();
});

test("a micro supplier's invoice shows the pay-by hint; a due date a day after it is refused", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  // PO-IN-000202 (Metro Trims, micro, Net 30): goods arrived 24 Nov 2026, so pay by 8 Jan 2027.
  await page.goto("/buying/invoices/new?po=po-in-000202");
  await expect(main.getByRole("heading", { level: 1, name: "Record the invoice from Metro Trims" })).toBeVisible();
  await expect(main.getByText(/MSME: pay by 8 Jan at the latest\./)).toBeVisible();
  await main.getByLabel("Number on their invoice").fill("MT-9101");
  await main.getByLabel("Quantity billed, line 1").fill("1");
  await main.getByLabel("Due date").fill("2027-01-09");
  await main.getByRole("button", { name: "Save as draft" }).click();
  await expect(main.getByText("Metro Trims is a micro enterprise (MSME), so pay by 8 Jan: 45 days after the goods arrived on 24 Nov.")).toBeVisible();
  await expect(page).toHaveURL(/\/buying\/invoices\/new/);
});

test("Reports shows the QC pass and Standing columns for supplier performance", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await page.goto("/buying/reports");
  await main.getByRole("radio", { name: "Supplier performance" }).click();
  await expect(main.getByRole("columnheader", { name: "QC pass" })).toBeVisible();
  await expect(main.getByRole("columnheader", { name: "Standing" })).toBeVisible();
});
