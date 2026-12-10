import { currentStep, expect, reload, test, useConsoleAs } from "./flow";

// Plan T1.12 (S1.12.1 3-way match, S1.12.2 screens), T1.13 (credit-note request prefilled from the invoice).

test("PO-IN-000212: the invoice for the full ordered 1,200 m shows a 120 m, ₹37,440 + GST difference; billing it again is caught", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("/today");
  await useConsoleAs(page, "Farah Khan");

  // The seeded invoice ST-2291 bills the full 1,200 m against 1,080 m received.
  await page.goto("/buying/purchase-orders/view?id=po-in-000212");
  await main.getByRole("link", { name: "ST-2291" }).click();
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Invoice ST-2291 from Shree Textiles Surat bills ₹37,440 more than the order and the delivery come to");
  await expect(main.getByRole("heading", { level: 2, name: "120 m billed that we cannot match" })).toBeVisible();
  await expect(main.getByText("A credit note would be ₹37,440 plus ₹1,872 tax, ₹39,312 in all.", { exact: false })).toBeVisible();
  await expect(main.getByRole("row", { name: /1,200 m 1,080 m 1,200 m ₹312 ₹312 ₹37,440/ })).toBeVisible();

  // Recording another invoice for the full ordered quantity: everything is already billed, so none of it matches.
  await useConsoleAs(page, "Aditi Rao");
  await page.goto("/buying/purchase-orders/view?id=po-in-000212");
  await main.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Record an invoice" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Record the invoice from Shree Textiles Surat" })).toBeVisible();
  await expect(main.getByText(/already billed 1,200 m/)).toBeVisible();
  await main.getByLabel("Number on their invoice").fill("ST-2299");
  await main.getByLabel("Quantity billed, line 1").fill("1200");
  await expect(main.getByText("This is ₹3,74,400 more than we owe.")).toBeVisible();
  await main.getByRole("button", { name: "Match it to the order" }).click();
  await expect(page).toHaveURL(/\/buying\/invoices\/view\?id=[^&]+$/);
  await reload(page);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Invoice ST-2299 from Shree Textiles Surat bills ₹3,74,400 more than the order and the delivery come to");
  await expect(main.getByText("Difference to resolve").first()).toBeVisible();
});

test("an invoice for the full ordered qty on a part-received PO is a difference; finance must give a note to accept it", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("/today");
  await useConsoleAs(page, "Farah Khan");

  // PO-IN-000208: 1,000 m ordered at ₹310 + 5% tax, 400 m received, not invoiced yet.
  await page.goto("/buying/invoices/new?po=po-in-000208");
  await expect(main.getByRole("heading", { level: 1, name: "Record the invoice from Shree Textiles Surat" })).toBeVisible();
  await expect(main.getByLabel("Quantity billed, line 1")).toHaveValue("400");
  await expect(main.getByText("This agrees with the order and the delivery.")).toBeVisible();
  await main.getByLabel("Number on their invoice").fill("ST-2310");
  await main.getByLabel("Quantity billed, line 1").fill("1000");
  await expect(main.getByText("This is ₹1,86,000 more than we owe.")).toBeVisible();
  await main.getByRole("button", { name: "Match it to the order" }).click();
  await expect(page).toHaveURL(/\/buying\/invoices\/view\?id=[^&]+$/);

  await reload(page);
  await expect(main.getByRole("heading", { level: 2, name: "600 m billed that we cannot match" })).toBeVisible();
  await expect(main.getByText("A credit note would be ₹1,86,000 plus ₹9,300 tax, ₹1,95,300 in all.", { exact: false })).toBeVisible();

  // Accepting the difference needs a note.
  await main.getByRole("button", { name: "Approve and accept the difference" }).click();
  const dialog = page.getByRole("dialog", { name: "Accept the difference?" });
  const approve = dialog.getByRole("button", { name: "Approve it" });
  await expect(approve).toBeDisabled();
  await dialog.getByLabel("Why is the difference accepted?").fill("   ");
  await expect(approve).toBeDisabled();
  await dialog.getByLabel("Why is the difference accepted?").fill("Mill ships the rest next week; billed early by agreement.");
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect(dialog).toBeHidden();

  await reload(page);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Invoice ST-2310 from Shree Textiles Surat is approved for payment");
  await expect(currentStep(page)).toHaveText("Approved");
  await expect(main.getByText("Mill ships the rest next week; billed early by agreement.").first()).toBeVisible();
});

test("only finance or the founder can accept an invoice difference", async ({ page }) => {
  await page.goto("/today");
  await useConsoleAs(page, "Aditi Rao");
  await page.goto("/buying/invoices/view?id=inv-000001");
  await expect(page.getByRole("main").getByRole("heading", { level: 2, name: "120 m billed that we cannot match" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "Approve and accept the difference" })).toHaveCount(0);
});

test("finance, who may raise returns, gets 'Ask for a credit note' on an invoice difference", async ({ page }) => {
  await page.goto("/today");
  await useConsoleAs(page, "Farah Khan");
  await page.goto("/buying/invoices/view?id=inv-000001");
  await expect(page.getByRole("main").getByRole("heading", { level: 2, name: "120 m billed that we cannot match" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Ask for a credit note" })).toBeVisible();
});

test("'Ask for a credit note' on an invoice opens the returns form with the invoice attached", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("/today");
  await useConsoleAs(page, "Aditi Rao");
  await page.goto("/buying/invoices/view?id=inv-000001");
  await main.getByRole("link", { name: "Ask for a credit note" }).click();

  await expect(page).toHaveURL(/\/buying\/returns\/new\?po=po-in-000212&kind=short&invoice=/);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("New credit note request for PO-IN-000212");
  await expect(main.getByLabel(/^Quantity for /)).toHaveValue("120");
  await expect(main.getByText("₹39,312", { exact: true })).toBeVisible();
  // The invoice is attached by the supplier's number, as the field label says.
  await expect.soft(main.getByLabel("Supplier invoice number")).toHaveValue("ST-2291");

  await main.getByLabel("Why is this being raised?").fill("Billed 1,200 m, 1,080 m arrived.");
  await main.getByRole("button", { name: "Raise credit note request" }).click();
  await expect(page).toHaveURL(/\/buying\/returns\/view\?id=[^&]+$/);
  await reload(page);
  await expect.soft(main.getByText("ST-2291", { exact: true })).toBeVisible();

  await page.goto("/buying/returns");
  await expect(main.getByRole("row").filter({ hasText: "PO-IN-000212" })).toHaveCount(1);
});
