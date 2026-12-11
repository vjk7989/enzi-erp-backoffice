import { type Page } from "@playwright/test";
import { currentStep, expect, localDate, pick, reload, signInAs, switchTo, test, viewRe, viewUrl } from "./flow";

// Plan Phase 1b SB2.1 / SB2.2 / SB3.1: work orders (job-work POs) — release, issue materials (capped at required + 5%),
// start work, receive, and the printed work order. Demo rule: work orders from ₹1,00,000 need the founder.

/** Sourcing raises a Kavya work order for Pace Tees with tax 0 (total = qty × rate) and presses "Save and release". */
async function raiseWorkOrder(page: Page, qty: number, rate: number) {
  const main = page.getByRole("main");
  await page.goto("/buying/purchase-orders/new?kind=job-work");
  await expect(main.getByRole("heading", { level: 1, name: "New work order" })).toBeVisible();
  await pick(page, "Supplier", /^Kavya Apparels Tiruppur/);
  await pick(page, "Deliver to", "Bhiwandi warehouse");
  await page.getByLabel("What it is for").fill("E2E Pace Tee stitching");
  await pick(page, "Material, line 1", /^GAR-PACE-TEE/);
  await page.getByLabel("Quantity, line 1").fill(String(qty));
  await page.getByLabel("Rate, line 1").fill(String(rate));
  await page.getByLabel("Tax percent, line 1").fill("0");
  await page.getByLabel("Due date, line 1").fill(localDate(30));
  await pick(page, "Supplied material, row 1", /^FAB-JER-EMB/);
  await page.getByLabel("Quantity per unit, row 1").fill("0.22");
  await main.getByRole("button", { name: "Save and release" }).click();
  await expect(page).toHaveURL(viewRe("purchase-orders"));
}

test("a work order just under ₹1 lakh is released at once; one at ₹1 lakh waits for approval", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");

  await raiseWorkOrder(page, 1000, 99.99); // ₹99,990
  await expect(currentStep(page)).toHaveText("Released");
  await expect(main.getByText("Work order", { exact: true }).first()).toBeVisible();
  const components = main.getByLabel("Materials supplied by ENZI", { exact: true });
  await expect(components.getByRole("row").filter({ hasText: "Single jersey 180 gsm in Ember" })).toContainText("220 kg");
  await reload(page);
  await expect(currentStep(page)).toHaveText("Released");

  await raiseWorkOrder(page, 1000, 100); // ₹1,00,000: the rule's lower bound is inclusive
  await expect(main.getByText("Waiting for approval", { exact: true })).toBeVisible();
  await expect(currentStep(page)).toHaveText("Draft");
});

test("work order PO-IN-000222: warehouse issues in part, over-issue is refused, sourcing starts work, a delivery is recorded, and it prints", async ({ page }) => {
  const main = page.getByRole("main");
  const woUrl = viewUrl("purchase-orders", "po-in-000222");
  const components = main.getByLabel("Materials supplied by ENZI", { exact: true });
  const jersey = components.getByRole("row").filter({ hasText: "Single jersey 180 gsm in Ember" });
  const dialog = page.getByRole("dialog");
  const jerseyQty = dialog.getByLabel(/^Single jersey 180 gsm in Ember \(to issue /);
  const overIssue = dialog.getByText("Single jersey 180 gsm in Ember: that is more than the 5% allowed over what the work order needs");

  // The stepper names the work-order steps.
  await signInAs(page, "Rajesh Patil");
  await page.goto(woUrl);
  await expect(main.locator('[data-slot="stepper"] li')).toHaveText(["Draft", "Released", "Materials issued", "In progress", "Partly received", "Received", "Closed"]);
  await expect(currentStep(page)).toHaveText("Released");
  // 1,200 tees × 0.22 kg = 264 kg required; at most 277.2 kg (required + 5%) may ever be issued.
  await expect(jersey).toContainText("264 kg");
  await expect(components.getByText("Nothing has been issued yet.")).toBeVisible();

  // Nothing entered is refused.
  await components.getByRole("button", { name: "Issue materials" }).click();
  await dialog.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(dialog.getByText("Enter a quantity to issue")).toBeVisible();
  // Over the cap by 0.01 kg is refused.
  await jerseyQty.fill("277.21");
  await dialog.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(overIssue).toBeVisible();
  // A partial issue goes through.
  await jerseyQty.fill("100");
  await dialog.getByLabel("Note", { exact: true }).fill("First lot");
  await dialog.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(currentStep(page)).toHaveText("Materials issued");
  await expect(jersey).toContainText("100 kg");
  await expect(jersey).toContainText("164 kg");
  await expect(components.getByRole("listitem").filter({ hasText: "Rajesh Patil" })).toContainText("First lot");

  // The cap counts what is already issued: 100 + 177.3 is over 277.2, 100 + 177.2 is exactly the cap.
  await components.getByRole("button", { name: "Issue materials" }).click();
  await expect(jerseyQty).toBeVisible();
  await jerseyQty.fill("177.3");
  await dialog.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(overIssue).toBeVisible();
  await jerseyQty.fill("177.2");
  await dialog.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(jersey).toContainText("277.2 kg");
  await reload(page);
  await expect(currentStep(page)).toHaveText("Materials issued");
  await expect(jersey).toContainText("277.2 kg");

  // Sourcing starts the work.
  await switchTo(page, "Aditi Rao");
  await main.getByRole("button", { name: "Start work" }).click();
  await expect(currentStep(page)).toHaveText("In progress");
  await reload(page);
  await expect(currentStep(page)).toHaveText("In progress");

  // Warehouse records the first 500 tees.
  await switchTo(page, "Rajesh Patil");
  await main.getByRole("link", { name: "Record a delivery" }).first().click();
  await expect(page).toHaveURL(/\/buying\/receipts\/new\?po=po-in-000222/);
  await page.getByLabel("Quantity received, line 1").fill("500");
  // Garments need a size split that adds up to the received quantity.
  await page.getByRole("button", { name: "Post this receipt" }).click();
  await expect(main.getByText("The sizes add up to 0, not the 500 received.").first()).toBeVisible();
  await expect(page).toHaveURL(/\/buying\/receipts\/new\?po=/);
  const split = { S: "100", M: "200", L: "150", XL: "49" };
  for (const [size, qty] of Object.entries(split)) await page.getByLabel(`Size ${size}, line 1`, { exact: true }).fill(qty);
  await page.getByRole("button", { name: "Post this receipt" }).click();
  await expect(main.getByText("The sizes add up to 499, not the 500 received.").first()).toBeVisible();
  await page.getByLabel("Size XL, line 1", { exact: true }).fill("50");
  await page.getByRole("button", { name: "Post this receipt" }).click();
  await expect(page).toHaveURL(viewRe("receipts"));

  // The posted receipt holds the tees awaiting inspection, and the inspection queue lists each delivered SKU.
  const receiptNumber = (await main.getByText(/^GRN-\d{6}$/).first().textContent())!.trim();
  await expect(main.getByRole("row").filter({ hasText: "Pace Tee" })).toContainText("Awaiting inspection");
  await page.goto("/stock/inspection");
  const queue = main.locator('[data-slot="card"]').filter({ has: page.getByRole("link", { name: receiptNumber, exact: true }) });
  const sizes = { S: "100", M: "200", L: "150", XL: "50" };
  for (const [size, qty] of Object.entries(sizes)) {
    const row = queue.getByRole("row").filter({ has: page.getByRole("rowheader", { name: `Pace Tee · Ember · ${size}`, exact: true }) });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Bhiwandi warehouse");
    await expect(row).toContainText("Awaiting inspection");
    await expect(row.getByRole("cell").nth(3)).toHaveText(qty);
  }
  await expect(queue.getByRole("rowheader", { name: /^Pace Tee · Ember · / })).toHaveCount(4);
  await expect(queue.getByRole("rowheader", { name: "Pace Tee · Ember · XS" })).toHaveCount(0);
  await page.goto(woUrl);
  await reload(page);
  await expect(currentStep(page)).toHaveText("Partly received");

  // The printed work order.
  await page.goto("/buying/purchase-orders/print?id=po-in-000222");
  const sheet = main.locator("article");
  await expect(sheet.getByRole("heading", { level: 1 })).toHaveText("Work order");
  await expect(sheet.getByText("PO-IN-000222", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("columnheader", { name: "Item to make" })).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "Materials supplied by ENZI" })).toBeVisible();
  const printed = sheet.getByRole("row").filter({ hasText: "Single jersey 180 gsm in Ember" });
  await expect(printed).toContainText("264 kg");
  await expect(printed).toContainText("277.2 kg");
  await expect(main.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
});
