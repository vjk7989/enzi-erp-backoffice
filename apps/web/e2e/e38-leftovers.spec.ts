import { readFileSync } from "node:fs";

import { type Locator, type Page } from "@playwright/test";
import { expect, localDate, pick, signInAs, switchTo, test } from "./flow";
import { fillStable, postNewEvents } from "./money";

// Epic E38 (docs/bmad/epics/e38-leftovers.md, E38.14): an overdue jobber bill, the Run kit MRP floor, the founding multiplier,
// a refused save and the focus after Escape.

/** Opens a dialog from a button, clicking again until it shows (a click before hydration does nothing). */
async function openDialog(page: Page, button: Locator, name: string) {
  const dialog = page.getByRole("dialog", { name });
  await expect(async () => {
    if (!(await dialog.isVisible())) await button.click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return dialog;
}

/** The till at the store user's own store, with a session open (the seed has one; a float opens one otherwise). */
async function openTill(page: Page) {
  const main = page.getByRole("main");
  await page.goto("/selling/till");
  await expect(main.getByRole("heading", { level: 1, name: "Till" })).toBeVisible();
  const open = main.getByRole("button", { name: "Open till" });
  const close = main.getByRole("button", { name: "Close the till" });
  await expect(open.or(close)).toBeVisible();
  if (await open.isVisible()) {
    await fillStable(main.getByLabel("Float (₹)"), "2000");
    await open.click();
  }
  await expect(close).toBeVisible();
}

/** Puts one Ember M tee in the cart and returns the total the till shows, in rupees. */
async function addTee(page: Page) {
  const main = page.getByRole("main");
  await fillStable(main.getByLabel("SKU code"), "sku-pace-tee-ember-m");
  await main.getByRole("button", { name: "Add item" }).click();
  await expect(main.getByText("Pace Tee · Ember · M × 1")).toBeVisible();
  const total = main.getByText(/^Total ₹/);
  await expect(total).toBeVisible();
  return Number((await total.textContent())!.replace(/[^\d.]/g, ""));
}

test("finance sees an overdue jobber bill on Needs attention and pays it as a jobber bill", async ({ page }) => {
  test.setTimeout(420_000);
  const main = page.getByRole("main");

  // The seed has no jobber bill: sourcing sends 700 cut pieces of PO-IN-000222 to Threadline at ₹60 and takes them all back.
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

  // Finance records the bill 40 days back. Threadline is paid 30 days after, so it was due 10 days ago.
  await switchTo(page, "Farah Khan");
  await page.goto("/buying/jobber-bills");
  const tick = main.getByRole("table", { name: "Not billed yet" }).getByRole("checkbox", { name: "Select JWC-000001" });
  await expect(async () => {
    if (!(await tick.isChecked())) await tick.click();
    await expect(tick).toBeChecked({ timeout: 1_000 });
  }).toPass();
  const record = await openDialog(page, main.getByRole("button", { name: "Record bill" }), "Record a jobber bill");
  await fillStable(record.getByLabel("Jobber's bill number"), "TE/380");
  await fillStable(record.getByLabel("Bill date"), localDate(-40));
  await record.getByRole("button", { name: "Record bill" }).click();
  await expect(record).toBeHidden();
  const bill = main.getByRole("table", { name: "Jobber bills" }).getByRole("row").filter({ hasText: "JB-000001" });
  await main.getByRole("button", { name: "Approve JB-000001" }).click();
  await expect(bill).toContainText("Approved");
  await postNewEvents(page);

  const item = main.getByRole("link").filter({ hasText: "Threadline Embroidery Tiruppur jobber bill JB-000001 is 10 days overdue" });
  await page.goto("/needs-attention");
  await expect(item).toHaveCount(1);
  await expect(item).toHaveAttribute("href", /\/buying\/jobber-bills\/?$/);

  await page.goto("/money/payment-runs");
  const make = await openDialog(page, main.getByRole("button", { name: "Make a payment run" }), "Make a payment run");
  await make.getByRole("radio", { name: "INR" }).click();
  // 700 × ₹60 = ₹42,000, plus 5 % GST = ₹44,100; TDS 2 % of ₹42,000 = ₹840; net ₹43,260.
  const sentence = "₹44,100.00 less TDS ₹840.00 = ₹43,260.00";
  const due = make.getByRole("checkbox", { name: /^Jobber bill JB-000001 · due / });
  await expect(due).toHaveAccessibleName(new RegExp(sentence.replace(/\./g, "\\.")));
  await due.check();
  await make.getByRole("button", { name: "Save as draft" }).click();
  await expect(page).toHaveURL(/\/money\/payment-runs\/view\/?\?id=PMT-SG-\d+$/);
  await expect(main.getByRole("table", { name: "Suppliers in this run" })).toContainText(`JB-000001: ${sentence}`);
  const run = /PMT-SG-\d+/.exec(page.url())![0];

  await switchTo(page, "Sujith");
  await main.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(main.getByText("Approved by", { exact: true })).toBeVisible();

  await switchTo(page, "Farah Khan");
  const [download] = await Promise.all([page.waitForEvent("download"), main.getByRole("button", { name: "Download bank list (CSV)" }).click()]);
  // The net of the sentence above.
  expect(readFileSync((await download.path())!, "utf8")).toContain("43260.00,INR,");
  const paid = await openDialog(page, main.getByRole("button", { name: "Mark paid" }), `Mark ${run} paid?`);
  await paid.getByRole("button", { name: "Mark paid" }).click();
  await expect(paid).toBeHidden();

  await page.goto("/buying/jobber-bills");
  await expect(bill).toContainText("Paid");
  await page.goto("/needs-attention");
  // The heading changes from "Needs attention" once the list has loaded.
  await expect(main.getByRole("heading", { level: 1, name: /someone|Nothing needs anyone/ })).toBeVisible();
  await expect(item).toHaveCount(0);
});

test("a Jogger MRP cut below the Run kit is refused; one rupee higher is saved", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/stock/styles/edit?id=sty-flex-jogger");
  const mrp = main.getByLabel("MRP in rupees");
  await expect(mrp).toHaveValue("3299");
  // The Jogger is cut, not the Tee: the Tee trio would refuse a Tee cut too. The member price (₹2,999) must not be in the way.
  await fillStable(main.getByLabel("Member price (same in every store and online)"), "");
  // Run kit ₹4,999 − Pace Tee ₹2,499 = ₹2,500 is the lowest Jogger MRP; ₹2,499 gives items worth ₹4,998.
  await fillStable(mrp, "2499");
  await main.getByRole("button", { name: "Save style" }).click();
  await expect(main.getByText("This MRP leaves bundle BND-RUN-KIT (Run kit) priced at ₹4,999.00, above the ₹4,998.00 MRP of its items.")).toBeVisible();
  await expect(page).toHaveURL(/\/stock\/styles\/edit\/?\?id=sty-flex-jogger$/);

  await fillStable(mrp, "2500");
  await main.getByRole("button", { name: "Save style" }).click();
  await expect(page).toHaveURL(/\/stock\/styles\/?$/);
  await page.goto("/stock/styles/edit?id=sty-flex-jogger");
  await expect(mrp).toHaveValue("2500");
});

test("the founder sets the founding multiplier to 3 and the next till sale earns three times the points", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  const label = "Founding members earn points times";
  await signInAs(page, "Sujith");
  await page.goto("/settings/policies");
  const dialog = await openDialog(page, main.getByRole("button", { name: `Edit ${label}` }), "Edit this policy");
  await dialog.getByRole("textbox", { name: label }).fill("3");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByRole("row").filter({ hasText: label }).getByRole("cell", { name: "Changed", exact: true })).toBeVisible();

  await switchTo(page, "Priya Nair");
  await openTill(page);
  // cus-003 Kabir Malhotra is a Founding member in the seed.
  await expect(async () => {
    await main.getByLabel("Customer mobile number").fill("9800010003");
    await main.getByRole("button", { name: "Find customer" }).click();
    await expect(main.getByRole("status").filter({ hasText: /Kabir Malhotra · Member/ })).toBeVisible({ timeout: 1_000 });
  }).toPass();
  const total = await addTee(page);
  await main.getByRole("button", { name: "Take payment" }).click();
  const tender = page.getByRole("dialog", { name: "Take payment" });
  await tender.getByLabel("Card (₹)").fill(String(total));
  await tender.getByRole("button", { name: "Complete sale" }).click();
  await expect(page).toHaveURL(/\/selling\/sales\/view\/?\?id=/);
  // One point per whole ₹100 paid, times 3 (the member price ₹2,299 gives 22 × 3 = 66).
  await expect(main.getByText(`Points earned: ${Math.floor(total / 100) * 3}`, { exact: true })).toBeVisible();
});

test("with storage writes refused, a till sale shows the storage message once", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Priya Nair");
  await openTill(page);
  const total = await addTee(page);
  await main.getByRole("button", { name: "Take payment" }).click();
  const tender = page.getByRole("dialog", { name: "Take payment" });
  await tender.getByLabel("Card (₹)").fill(String(total));
  await expect(tender.getByRole("status")).toHaveText("Paid in full");

  // From here on every write is refused, as by a full storage.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await tender.getByRole("button", { name: "Complete sale" }).click();
  const message = page.getByText("This browser's storage is full. Export what you need, then reset the demo data.");
  await expect(message).toHaveCount(1);
  await expect(message).toBeVisible();
  // The button is free again, so the save is over: still one message, and no sale.
  await expect(tender.getByRole("button", { name: "Complete sale" })).toBeEnabled();
  await expect(message).toHaveCount(1);
  await expect(page).toHaveURL(/\/selling\/till\/?$/);
});

test("Escape in a dialog of the chart of accounts returns to its button", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await page.goto("/money/books/chart");
  const add = main.getByRole("button", { name: "Add account" });
  await expect(add).toBeEnabled();
  const added = await openDialog(page, add, "Add account");
  await page.keyboard.press("Escape");
  await expect(added).toBeHidden();
  await expect(add).toBeFocused();

  // The same from a button inside the table.
  await fillStable(main.getByRole("searchbox", { name: "Search the table" }), "6310");
  const edit = main.getByRole("button", { name: "Edit 6310 Store rent" });
  const edited = await openDialog(page, edit, "Edit account");
  await page.keyboard.press("Escape");
  await expect(edited).toBeHidden();
  await expect(edit).toBeFocused();
});
