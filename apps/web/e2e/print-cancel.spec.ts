import { type Page } from "@playwright/test";
import { currentStep, expect, localDate, pick, reload, signInAs, switchTo, test, viewRe, viewUrl } from "./flow";

// Plan Phase 1b SB2.2 / SB2.3 / SB3.1: printable PO, cancellation with a reason, line discount, attachments.

/** Sourcing raises a Shree bone-jersey PO (tax 5%) and presses "Save and send". Returns the PO view URL. */
async function raisePo(page: Page, qty: number, rate: number, discount?: number) {
  await page.goto("/buying/purchase-orders/new");
  await pick(page, "Supplier", /^Shree Textiles Surat/);
  await pick(page, "Deliver to", "Bhiwandi warehouse");
  await page.getByLabel("What it is for").fill("E2E print and cancel");
  await pick(page, "Material, line 1", /^FAB-JER-BON/);
  await page.getByLabel("Quantity, line 1").fill(String(qty));
  await page.getByLabel("Rate, line 1").fill(String(rate));
  if (discount !== undefined) await page.getByLabel("Discount percent, line 1").fill(String(discount));
  await page.getByLabel("Due date, line 1").fill(localDate(30));
  await page.getByRole("button", { name: "Save and send" }).click();
  await expect(page).toHaveURL(viewRe("purchase-orders"));
  return page.url();
}

/** The value next to a label in the printed totals. */
const printedTotal = (page: Page, label: string) => page.getByRole("main").locator(`article dt:text-is("${label}") + dd`);

test("the print view of an approved PO shows the letterhead, totals to 2 decimals and the approval stamp", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  const poUrl = await raisePo(page, 1000, 312); // ₹3,12,000 + 5% tax = ₹3,27,600: needs the founder
  const number = (await main.getByText(/^PO-IN-\d{6}$/).first().textContent())!.trim();

  // Before approval the print is marked as a draft.
  await main.getByRole("link", { name: "Print", exact: true }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/print\?id=/);
  await expect(main.getByText("DRAFT — not approved")).toBeVisible();
  await expect(main.locator("article")).toContainText("Not yet approved");

  await switchTo(page, "Sujith");
  await page.goto(poUrl);
  await main.getByLabel("Approval", { exact: true }).getByRole("button", { name: "Approve", exact: true }).click();
  await expect(currentStep(page)).toHaveText("Sent");

  await main.getByRole("link", { name: "Print", exact: true }).click();
  const sheet = main.locator("article");
  await expect(sheet.getByRole("heading", { level: 1 })).toHaveText("Purchase order");
  await expect(sheet.getByText(number, { exact: true })).toBeVisible();
  await expect(sheet.getByText("ENZI India", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Shree Textiles Surat", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Bhiwandi warehouse", { exact: true })).toBeVisible();
  await expect(sheet.getByText("Status: Sent")).toBeVisible();
  await expect(printedTotal(page, "Subtotal")).toHaveText("₹3,12,000.00");
  await expect(printedTotal(page, "Charges")).toHaveText("₹0.00");
  await expect(printedTotal(page, "Tax")).toHaveText("₹15,600.00");
  await expect(printedTotal(page, "Total")).toHaveText("₹3,27,600.00");
  await expect(sheet.getByText(/^Approved by Sujith, Founder, /)).toBeVisible();
  await expect(main.getByText("DRAFT — not approved")).toHaveCount(0);
  await expect(sheet.getByText("Authorised signatory")).toBeVisible();
  await expect(main.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
  // No discount on any line: no Discount column.
  await expect(sheet.getByRole("columnheader", { name: "Discount" })).toHaveCount(0);
});

test("the print view of a seeded draft carries the DRAFT watermark; a missing id says so", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/buying/purchase-orders/print?id=po-in-000219");
  await expect(main.locator("article").getByRole("heading", { level: 1 })).toHaveText("Purchase order");
  await expect(main.getByText("DRAFT — not approved")).toBeVisible();
  await expect(main.locator("article")).toContainText("Status: Draft");
  await expect(main.locator("article")).toContainText("Not yet approved");
  await expect(printedTotal(page, "Total")).toHaveText(/^₹[\d,]+\.\d{2}$/);

  await page.goto("/buying/purchase-orders/print?id=po-does-not-exist");
  await expect(main.getByText("We can't find that purchase order.")).toBeVisible();
});

test("cancelling a sent PO needs a reason, and 'Other' needs a note", async ({ page }) => {
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");
  const note = "Kavya closed the line for Diwali.";
  await signInAs(page, "Aditi Rao");
  await page.goto(viewUrl("purchase-orders", "po-in-000218"));
  await expect(currentStep(page)).toHaveText("Sent");

  // "Keep the order" leaves it alone.
  await main.getByRole("button", { name: "Cancel the order" }).click();
  await dialog.getByRole("button", { name: "Keep the order" }).click();
  await expect(dialog).toBeHidden();
  await expect(currentStep(page)).toHaveText("Sent");

  await main.getByRole("button", { name: "Cancel the order" }).click();
  await expect(dialog.getByRole("heading", { name: "Cancel order" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel the order" }).click();
  await expect(dialog.getByText("Choose a reason")).toBeVisible();

  await pick(page, dialog.getByRole("combobox", { name: "Reason" }), "Other");
  await expect(dialog.getByLabel("Note (required)")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel the order" }).click();
  await expect(dialog.getByText("Add a note when the reason is Other")).toBeVisible();
  // Spaces are not a note.
  await dialog.getByLabel("Note (required)").fill("   ");
  await dialog.getByRole("button", { name: "Cancel the order" }).click();
  await expect(dialog.getByText("Add a note when the reason is Other")).toBeVisible();

  await dialog.getByLabel("Note (required)").fill(note);
  await dialog.getByRole("button", { name: "Cancel the order" }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByText("This order was cancelled, so it has no lifecycle left to follow.")).toBeVisible();
  const card = main.getByLabel("Cancellation", { exact: true });
  await expect(card).toContainText(`Other · ${note} · Aditi Rao`);
  await reload(page);
  await expect(card).toContainText(`Other · ${note}`);
  await expect(main.getByRole("button", { name: "Cancel the order" })).toHaveCount(0);
});

test("cancelling the remainder of part-received PO-IN-000208 closes it and shows the cancelled quantity", async ({ page }) => {
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");
  await signInAs(page, "Aditi Rao");
  await page.goto(viewUrl("purchase-orders", "po-in-000208"));
  await expect(currentStep(page)).toHaveText("Partly received");
  await expect(main.getByRole("columnheader", { name: "Cancelled" })).toHaveCount(0);

  await main.getByRole("button", { name: "Cancel the remainder" }).click();
  await expect(dialog.getByRole("heading", { name: "Cancel the rest of the order" })).toBeVisible();
  await pick(page, dialog.getByRole("combobox", { name: "Reason" }), "Supplier can't deliver");
  await dialog.getByRole("button", { name: "Cancel the remainder" }).click();
  await expect(dialog).toBeHidden();

  // 1,000 m ordered, 400 m received: 600 m cancelled, and the order is closed.
  await expect(currentStep(page)).toHaveText("Closed");
  await expect(main.getByRole("columnheader", { name: "Cancelled" })).toBeVisible();
  const line = main.getByRole("row").filter({ hasText: "Single jersey 180 gsm" });
  await expect(line).toContainText("1,000 m");
  await expect(line).toContainText("400 m");
  await expect(line).toContainText("600 m");
  await expect(main.getByLabel("Cancellation", { exact: true })).toContainText("Supplier can't deliver");
  await expect(main.getByRole("button", { name: "Cancel the remainder" })).toHaveCount(0);

  await reload(page);
  await expect(currentStep(page)).toHaveText("Closed");
  await expect(line).toContainText("600 m");
});

test("a line discount is taken off the PO total and shows in the print Discount column; over 100% is refused", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");

  // Over 100% does not save.
  await page.goto("/buying/purchase-orders/new");
  await pick(page, "Supplier", /^Shree Textiles Surat/);
  await pick(page, "Deliver to", "Bhiwandi warehouse");
  await pick(page, "Material, line 1", /^FAB-JER-BON/);
  await page.getByLabel("Quantity, line 1").fill("100");
  await page.getByLabel("Rate, line 1").fill("300");
  await page.getByLabel("Discount percent, line 1").fill("101");
  await page.getByLabel("Due date, line 1").fill(localDate(30));
  await page.getByRole("button", { name: "Save and send" }).click();
  await expect(main.getByText("Some fields need another look. They are marked below.")).toBeVisible();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/new\/?$/);

  // 10% off: 100 m × ₹300 = ₹30,000 → ₹27,000, + 5% tax = ₹28,350.
  await page.getByLabel("Discount percent, line 1").fill("10");
  await expect(main.locator('dt:text-is("Lines") + dd')).toHaveText("₹27,000");
  await page.getByRole("button", { name: "Save and send" }).click();
  await expect(page).toHaveURL(viewRe("purchase-orders"));
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(main.getByRole("columnheader", { name: "Discount" })).toBeVisible();
  const line = main.getByRole("row").filter({ hasText: "Single jersey 180 gsm" });
  await expect(line).toContainText("10%");
  await expect(line).toContainText("₹27,000");
  await expect(main.getByText("₹28,350", { exact: true }).first()).toBeVisible();

  await main.getByRole("link", { name: "Print", exact: true }).click();
  const sheet = main.locator("article");
  await expect(sheet.getByRole("columnheader", { name: "Discount" })).toBeVisible();
  await expect(sheet.getByRole("row").filter({ hasText: "Single jersey 180 gsm" })).toContainText("10%");
  await expect(printedTotal(page, "Subtotal")).toHaveText("₹27,000.00");
  await expect(printedTotal(page, "Tax")).toHaveText("₹1,350.00");
  await expect(printedTotal(page, "Total")).toHaveText("₹28,350.00");
  // Under ₹2 lakh: sent without an approval round.
  await expect(sheet).toContainText("No approval needed");
});

// 1×1 transparent PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const LIMIT = 300 * 1024;

test("attachments on a PO: an image is kept, an SVG or an image over 300 KB keeps only its details; warehouse cannot add", async ({ page }) => {
  const main = page.getByRole("main");
  const files = main.getByLabel("Attachments", { exact: true });
  const input = files.getByLabel("Add a file");
  const item = (name: string) => files.getByRole("listitem").filter({ hasText: name });
  const detailsOnly = files.getByText("Only the file details are kept in this demo");

  await signInAs(page, "Aditi Rao");
  await page.goto(viewUrl("purchase-orders", "po-in-000219"));
  await expect(files.getByText("No files attached.")).toBeVisible();

  await input.setInputFiles({ name: "swatch.png", mimeType: "image/png", buffer: PNG });
  await expect(item("swatch.png")).toContainText("image/png");
  await expect(item("swatch.png").getByRole("link", { name: "View" })).toBeVisible();
  await expect(detailsOnly).toHaveCount(0);

  // SVG can carry script: details only, never the file.
  await input.setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') });
  await expect(item("logo.svg")).toContainText("image/svg+xml");
  await expect(item("logo.svg").getByRole("link", { name: "View" })).toHaveCount(0);
  await expect(detailsOnly).toBeVisible();

  // The size limit: exactly 300 KB is kept, one byte more is not.
  await input.setInputFiles({ name: "at-limit.png", mimeType: "image/png", buffer: Buffer.alloc(LIMIT) });
  await expect(item("at-limit.png").getByRole("link", { name: "View" })).toBeVisible();
  await expect(detailsOnly).toHaveCount(0);
  await input.setInputFiles({ name: "over-limit.png", mimeType: "image/png", buffer: Buffer.alloc(LIMIT + 1) });
  await expect(item("over-limit.png")).toContainText("300 KB");
  await expect(item("over-limit.png").getByRole("link", { name: "View" })).toHaveCount(0);
  await expect(detailsOnly).toBeVisible();

  await reload(page);
  await expect(files.getByRole("listitem")).toHaveCount(4);
  await expect(item("swatch.png").getByRole("link", { name: "View" })).toBeVisible();
  await expect(item("logo.svg").getByRole("link", { name: "View" })).toHaveCount(0);

  // Removing one.
  await files.getByRole("button", { name: "Remove logo.svg" }).click();
  await expect(item("logo.svg")).toHaveCount(0);
  await expect(files.getByRole("listitem")).toHaveCount(3);

  // The warehouse sees the files but cannot add or remove.
  await switchTo(page, "Rajesh Patil");
  await expect(item("swatch.png")).toBeVisible();
  await expect(files.getByLabel("Add a file")).toHaveCount(0);
  await expect(files.getByRole("button", { name: /^Remove / })).toHaveCount(0);
});
