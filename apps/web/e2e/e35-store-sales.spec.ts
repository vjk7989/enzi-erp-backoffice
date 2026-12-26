import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";
import { fillStable, postNewEvents, trialBalanceTotals } from "./money";

// Plan E35.8 (ADR-254 to ADR-257): a Bandra target, a till day with a courier paid from the drawer, points that wait out the
// return window, goodwill up to the limit, and finance reading it all in the books and the margin report.
//
// Figures by hand. Seed invoices of the Bandra store in December 2026 (no credit notes): total ₹52,588, taxable ₹44,566.08.
// The sale here is one Pace Tee at ₹2,299 including 5% GST: taxable 2,299 / 1.05 = ₹2,189.52. A new member is a founding
// member: floor(2,299 / 100) x 2 = 44 points. Sold on 12 Dec with a 15-day window, they can be used from 28 Dec.

const PHONE = "9876500022";
const SALE_DAY = new Date("2026-12-12T10:00:00+05:30");
const LATER = new Date("2026-12-29T10:00:00+05:30");

/** The till's customer search (retrying until hydration keeps the typed number). */
async function findCustomer(page: Page, shows: RegExp) {
  const main = page.getByRole("main");
  await expect(async () => {
    await main.getByLabel("Customer mobile number").fill(PHONE);
    await main.getByRole("button", { name: "Find customer" }).click();
    await expect(main.getByRole("status").filter({ hasText: shows })).toBeVisible({ timeout: 1_000 });
  }).toPass();
}

/** The customer's own page, reached through the customer list. */
async function openCustomer(page: Page) {
  const main = page.getByRole("main");
  await page.goto("/selling/customers");
  await fillStable(main.getByRole("searchbox", { name: "Search by phone or name" }), PHONE);
  const rows = main.getByRole("row").filter({ hasText: PHONE });
  await expect(rows).toHaveCount(1);
  await rows.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/selling\/customers\/view\/?\?id=/);
}

async function openTill(page: Page, float: string) {
  const main = page.getByRole("main");
  await fillStable(main.getByLabel("Float (₹)"), float);
  await main.getByRole("button", { name: "Open till" }).click();
  await expect(main.getByRole("button", { name: "Close the till" })).toBeVisible();
}

const bandraRow = (page: Page) => page.getByRole("main").getByRole("row").filter({ hasText: "Bandra" });

test("E35: target, till cash and close, waiting points, goodwill limit, the books and the margin report", async ({ page }) => {
  test.setTimeout(300_000);
  const main = page.getByRole("main");
  await page.clock.install({ time: SALE_DAY });

  await test.step("the founder sets December's target for Bandra", async () => {
    await signInAs(page, "Sujith");
    await page.goto("/selling/targets");
    // The sold figure is there before anything is typed: the page has loaded and is interactive soon after.
    await expect(bandraRow(page)).toContainText("52,588");
    await fillStable(main.getByLabel("Target for Bandra"), "60000");
    await main.getByRole("button", { name: "Save targets" }).click();
    await expect(page.getByText("The targets are saved.")).toBeVisible();
    // 52,588 of 60,000 = 87.6%, 7,412 still to sell.
    await expect(bandraRow(page)).toContainText("87.6%");
    await expect(bandraRow(page)).toContainText("7,412");
  });

  await test.step("the store opens the till with 5,000 and sells to a new member for cash", async () => {
    await switchTo(page, "Priya Nair");
    await page.goto("/selling/till");
    // The seeded session of this morning has no sales: close it at its ₹2,000 float.
    await main.getByRole("button", { name: "Close the till" }).click();
    const dialog = page.getByRole("dialog", { name: "Close the till" });
    await dialog.getByLabel("Counted cash").fill("2000");
    for (const m of ["card", "store credit", "points"]) await dialog.getByLabel(`Counted ${m}`).fill("0");
    await dialog.getByRole("button", { name: "Close and send to head office" }).click();
    await expect(dialog).toBeHidden();
    await openTill(page, "5000");

    await main.getByRole("button", { name: "Enrol" }).click();
    const enrol = page.getByRole("dialog", { name: "Enrol a member" });
    await enrol.getByLabel("Mobile number").fill(PHONE);
    await enrol.getByRole("button", { name: "Send code" }).click();
    const code = /Code sent \(demo\): (\S+)/.exec((await enrol.getByRole("status").textContent())!)![1]!;
    await enrol.getByLabel("Code").fill(code);
    await enrol.getByRole("button", { name: "Enrol" }).click();
    await expect(enrol).toBeHidden();
    await expect(main.getByRole("status").filter({ hasText: "Member · 0 points" })).toBeVisible();

    await main.getByRole("radio", { name: "Pace Tee" }).click();
    await main.getByRole("radio", { name: "Ember" }).click();
    await main.getByRole("listitem").filter({ hasText: /ready here/ }).getByRole("button", { name: "M", exact: true }).click();
    await expect(main.getByText("Total ₹2,299.00")).toBeVisible();
    await main.getByRole("button", { name: "Take payment" }).click();
    const tender = page.getByRole("dialog", { name: "Take payment" });
    await tender.getByLabel("Cash received (₹)").fill("2299");
    await expect(tender.getByRole("status")).toHaveText("Paid in full");
    await tender.getByRole("button", { name: "Complete sale" }).click();
    await expect(page).toHaveURL(/\/selling\/sales\/view\/?\?id=/);
    await expect(main.getByText("Points earned: 44", { exact: true })).toBeVisible();
  });

  await test.step("the store takes out 350 for a courier and closes with the right count", async () => {
    await page.goto("/selling/till");
    await main.getByRole("button", { name: "Cash in or out" }).click();
    const cash = page.getByRole("dialog", { name: "Cash in or out" });
    // Only the cash above the float can leave: the 2,299 just taken.
    await expect(cash).toContainText("Up to ₹2,299.00 can be taken out; the float stays in the till.");
    await expect(cash.getByRole("combobox", { name: "Reason" })).toHaveText("Small store expense (cash out)");
    await cash.getByLabel("Amount (₹)").fill("350");
    await cash.getByLabel("Note").fill("Courier for an alteration");
    await cash.getByRole("button", { name: "Save" }).click();
    await expect(cash).toBeHidden();

    await main.getByRole("button", { name: "Close the till" }).click();
    const dialog = page.getByRole("dialog", { name: "Close the till" });
    // 5,000 + 2,299 - 350 = 6,949.
    await expect(dialog.getByRole("row").filter({ hasText: /^Cash/ }).getByRole("cell").nth(1)).toHaveText("₹6,949.00");
    await expect(dialog.getByRole("list", { name: "Cash in and out" })).toContainText("Small store expense · out ₹350.00 · Courier for an alteration");
    await dialog.getByLabel("Counted cash").fill("6949");
    for (const m of ["card", "store credit", "points"]) await dialog.getByLabel(`Counted ${m}`).fill("0");
    await expect(dialog.getByLabel("Reason for the difference")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close and send to head office" }).click();
    await expect(dialog).toBeHidden();
    await expect(main.getByRole("button", { name: "Open till" })).toBeVisible();

    // The target has moved by the sale: 54,887 of 60,000 = 91.5%, 5,113 still to sell. Only the founder can type.
    await page.goto("/selling/targets");
    await expect(bandraRow(page)).toContainText("54,887");
    await expect(bandraRow(page)).toContainText("91.5%");
    await expect(bandraRow(page)).toContainText("5,113");
    await expect(main.getByLabel("Target for Bandra")).toHaveCount(0);
  });

  await test.step("the points show as waiting", async () => {
    await openCustomer(page);
    await expect(main.getByText("Balance 44 points · 0 can be used now · 44 from 28 Dec")).toBeVisible();
    await expect(main.getByRole("button", { name: "Give goodwill credit" })).toHaveCount(0);
  });

  await test.step("17 days later they can be used", async () => {
    await page.clock.setSystemTime(LATER);
    await page.goto("/selling/till");
    await openTill(page, "5000");
    await findCustomer(page, /Member · 44 points/);
    await main.getByLabel("SKU code").fill("sku-pace-tee-ember-l");
    await main.getByRole("button", { name: "Add item" }).click();
    await main.getByRole("button", { name: "Take payment" }).click();
    // The dialog offers 0 until orders and shipments are read.
    const tender = page.getByRole("dialog", { name: "Take payment" });
    await expect(tender.getByText("Available 44 points")).toBeVisible();
    await tender.getByRole("button", { name: "Back to the till" }).click();
    await expect(main.getByRole("status").filter({ hasText: "Member · 44 points" })).not.toContainText("can be used now");
  });

  await test.step("customer service gives 500 goodwill; 600 more is refused", async () => {
    await switchTo(page, "Neha Kulkarni");
    await openCustomer(page);
    const open = main.getByRole("button", { name: "Give goodwill credit" });
    const dialog = page.getByRole("dialog", { name: "Give goodwill credit" });
    await open.click();
    await expect(dialog).toContainText("₹1,000.00 can still be given to this customer in 30 days.");
    await dialog.getByLabel("Amount (₹)").fill("500");
    await dialog.getByLabel("Reason").fill("Waited long at the counter");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    const credit = main.getByRole("region", { name: "Store credit" });
    await expect(credit).toContainText("Balance: ₹500.00");
    await expect(credit.getByRole("row").filter({ hasText: "GW-000001" })).toContainText("Waited long at the counter");

    await open.click();
    await expect(dialog).toContainText("₹500.00 can still be given to this customer in 30 days.");
    await dialog.getByLabel("Amount (₹)").fill("600");
    await dialog.getByLabel("Reason").fill("Second apology");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Only ₹500.00 goodwill can still be given to this customer in 30 days.");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(credit).toContainText("Balance: ₹500.00");
    await expect(credit.getByRole("row").filter({ hasText: "GW-000002" })).toHaveCount(0);
  });

  await test.step("finance posts the new events and sees 6210 and 6010", async () => {
    await switchTo(page, "Farah Khan");
    expect(await postNewEvents(page)).toBeGreaterThan(0);
    const tb = await trialBalanceTotals(page, "ENZI India");
    expect(tb.debit).toBe(tb.credit);
    // Opening, debit, credit, closing: both accounts are new, so only these entries are in them.
    await expect(main.getByRole("row").filter({ hasText: "6210 Store petty expenses" })).toContainText(/0\.00\D*350\.00\D*0\.00\D*350\.00/);
    await expect(main.getByRole("row").filter({ hasText: "6010 Goodwill to customers" })).toContainText(/0\.00\D*500\.00\D*0\.00\D*500\.00/);
  });

  await test.step("finance opens the margin report", async () => {
    await page.goto("/money/reports?report=margin");
    const table = main.getByRole("table", { name: "Margin (INR, without GST)" });
    await expect(table).toBeVisible();
    await pick(page, main.getByRole("combobox", { name: "Place" }), "Mumbai Bandra store");
    // Seed 44,566.08 + this sale 2,189.52 = 46,755.60 for the store; 12 seeded pieces + 1.
    const total = table.getByRole("row").filter({ hasText: /^Total/ }).getByRole("cell");
    await expect(total.nth(1)).toHaveText("13");
    await expect(total.nth(2)).toHaveText("46755.60");
    // The only Pace Tee of the store in December is the one sold here. No Indian receipt of it, so it is costed at its standard
    // cost of 820: margin 2,189.52 - 820 = 1,369.52, which is 62.5% of sales.
    const tee = table.getByRole("row").filter({ hasText: "Pace Tee" }).getByRole("cell");
    await expect(tee.nth(1)).toHaveText("1");
    await expect(tee.nth(2)).toHaveText("2189.52");
    await expect(tee.nth(3)).toHaveText("820.00");
    await expect(tee.nth(4)).toHaveText("1369.52");
    await expect(tee.nth(5)).toHaveText("62.5%");
    await expect(tee.nth(6)).toHaveText("1 at standard cost");
  });
});
