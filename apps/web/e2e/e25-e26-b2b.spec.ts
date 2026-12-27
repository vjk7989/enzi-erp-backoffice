import { type Locator, type Page } from "@playwright/test";
import { expect, pick, reload, signInAs, switchTo, test } from "./flow";
import { amountOf, fillStable, postNewEvents, trialBalanceTotals } from "./money";

// Plan E26.12, the whole path of the epic "business sales": terms, order, part delivery, credit limit, receipt, goods back,
// the books and the margin report, and a month later the late invoice on Needs attention until the rest is paid.
//
// Figures by hand. Example Outfitters (Pune, so CGST and SGST) gets 30 days and a limit of 10,000. 12 Pace Tees at 800 without
// GST, 5%: 9,600 + 240 + 240 = 10,080. 10 delivered: 8,000 + 200 + 200 = 8,400, due 19 Dec + 30 days = 18 Jan 2027. The other 2
// are 1,680: 8,400 + 1,680 = 10,080, which is 80 over the limit. 5,000 received, 1 piece back (800 + 20 + 20 = 840):
// 8,400 - 5,000 - 840 = 2,560 open. No Indian receipt of Pace Tee Charcoal, so a piece costs its standard 820: 10 out = 8,200,
// 1 back = 820, so 7,380 for 9 pieces that sold for 7,200: a margin of -180, which is -2.5%.

const SALE_DAY = new Date("2026-12-19T10:00:00+05:30");
const LATER = new Date("2027-01-20T10:00:00+05:30");
const CUSTOMER = "Example Outfitters";
const ITEM = "Pace Tee · Charcoal · M";
const INVOICE = "MH-B-2627-000001";
const LATE = `${CUSTOMER} owes ₹2,560.00, 2 days late`;

/** The one line of the order: ordered, set aside, waiting, delivered, cancelled, back. */
async function expectLine(page: Page, figures: string[]) {
  const cells = page.getByRole("main").getByRole("row").filter({ hasText: ITEM }).getByRole("cell");
  for (const [i, value] of figures.entries()) await expect(cells.nth(i + 1)).toHaveText(value);
}

/** Money > Receivables, with the figure tiles loaded. */
async function openReceivables(page: Page, owed: string, overdue: string) {
  const main = page.getByRole("main");
  await page.goto("/money/receivables");
  await expect(main.locator('[data-slot="kpi-tile"]').filter({ hasText: "Owed" })).toContainText(owed);
  await expect(main.locator('[data-slot="kpi-tile"]').filter({ hasText: "Overdue" })).toContainText(overdue);
  await expect(main.locator('[data-slot="kpi-tile"]').filter({ hasText: "Unused money" })).toContainText("₹0.00");
  return main;
}

/** Needs attention, narrowed to late customer invoices. */
async function openLateCustomers(page: Page) {
  await page.goto("/needs-attention");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^\d+ things need someone$/);
  await pick(page, "What", "Customer invoices overdue");
}

/** Debit and credit of an account in the trial balance on screen; 0 when it did not move. */
async function moved(main: Locator, code: string): Promise<{ debit: number; credit: number }> {
  const cells = main.getByRole("row").filter({ hasText: new RegExp(`^${code} `) }).getByRole("cell");
  if ((await cells.count()) === 0) return { debit: 0, credit: 0 };
  return { debit: amountOf((await cells.nth(2).textContent())!), credit: amountOf((await cells.nth(3).textContent())!) };
}

test("E25+E26: terms, order, delivery, credit limit, receipt, goods back, the books, the margin and a late invoice", async ({ page }) => {
  test.setTimeout(300_000);
  const main = page.getByRole("main");
  let orderUrl = "";
  await page.clock.install({ time: SALE_DAY });

  await test.step("finance gives the customer 30 days and a limit of 10,000", async () => {
    await signInAs(page, "Farah Khan");
    await page.goto("/selling/business-customers");
    await main.getByRole("link", { name: CUSTOMER }).click();
    await expect(main.getByText("Pay first", { exact: true })).toBeVisible();
    await main.getByRole("link", { name: "Edit", exact: true }).click();
    // Finance changes the terms only, not who the customer is.
    await expect(main.getByLabel("Business name")).toBeDisabled();
    await fillStable(main.getByLabel("Days to pay"), "30");
    await fillStable(main.getByLabel("Credit limit (₹)"), "10000");
    await main.getByRole("button", { name: "Save customer" }).click();
    await expect(page).toHaveURL(/\/selling\/business-customers\/view\/?\?id=/);
    await expect(main.getByText(/Payment terms changed from 0 to 30 days\./)).toBeVisible();
    await expect(main.getByText(/Credit limit changed from .*0.* to .*10,000/)).toBeVisible();
    await expect(main.getByText("Pay first", { exact: true })).toHaveCount(0);
  });

  await test.step("the founder orders 12 pieces at 800; all are set aside", async () => {
    await switchTo(page, "Sujith");
    await page.goto("/selling/business-orders/new");
    await pick(page, "Business customer", CUSTOMER);
    await expect(main.getByRole("status").filter({ hasText: "Credit limit" })).toHaveText("Credit limit ₹10,000.00, 30 days to pay. Delivery in Maharashtra.");
    await fillStable(main.getByLabel("Their order number (optional)"), "EO-77");
    await pick(page, "Style", /^Pace Tee$/);
    await pick(page, "Colour", "Charcoal");
    await pick(page, "Size", /^M$/);
    await fillStable(main.getByLabel("Quantity"), "12");
    await fillStable(main.getByLabel("Price without GST (₹)"), "800");
    await expect(main.getByText("Taxable value ₹9,600.00 · CGST ₹240.00 · SGST ₹240.00 · Total ₹10,080.00")).toBeVisible();
    await main.getByRole("button", { name: "Save order" }).click();
    await expect(main.getByRole("heading", { level: 1, name: "BO-000001" })).toBeVisible();
    orderUrl = page.url();
    await expectLine(page, ["12", "12", "0", "0", "0", "0"]);
  });

  await test.step("the warehouse delivers 10; the other 2 would go over the limit and are refused", async () => {
    await switchTo(page, "Rajesh Patil");
    await expectLine(page, ["12", "12", "0", "0", "0", "0"]);
    const dialog = page.getByRole("dialog", { name: "Deliver BO-000001" });
    const pieces = dialog.getByLabel(`Pieces of ${ITEM}`);
    await main.getByRole("button", { name: "Deliver", exact: true }).click();
    await expect(pieces).toHaveValue("12");
    await pieces.fill("10");
    await expect(dialog.locator("dl")).toHaveText("Total with GST₹8,400.00Owed now₹0.00Credit limit₹10,000.00Left of the limit₹10,000.00");
    await expect(dialog.getByRole("list", { name: "Bins to take from" })).toContainText(ITEM);
    await dialog.getByRole("button", { name: "Deliver", exact: true }).click();
    await expect(dialog.getByText("Delivered. The tax invoice is made.")).toBeVisible();
    await dialog.getByRole("link", { name: "Print tax invoice" }).click();
    await expect(page.getByText(INVOICE).first()).toBeVisible();
    await expect(page.getByText("Due date 18 Jan 2027")).toBeVisible();
    await expect(page.getByText("Buyer's order number EO-77")).toBeVisible();

    await page.goto(orderUrl);
    await expect(main.getByText("Part delivered", { exact: true })).toBeVisible();
    await expectLine(page, ["12", "2", "0", "10", "0", "0"]);
    await main.getByRole("button", { name: "Deliver", exact: true }).click();
    await expect(pieces).toHaveValue("2");
    await expect(dialog.locator("dl")).toHaveText("Total with GST₹1,680.00Owed now₹8,400.00Credit limit₹10,000.00Left of the limit₹1,600.00");
    // Only the founder may go over, so the warehouse is not asked for a reason.
    await expect(dialog.getByLabel("Reason for going over the limit")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Deliver", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText(`This delivery is ₹80.00 over the credit limit of ${CUSTOMER}. Record a payment, deliver less, or ask the founder.`);
    // Nothing moved.
    await reload(page);
    await expectLine(page, ["12", "2", "0", "10", "0", "0"]);
  });

  await test.step("finance records 5,000, which goes on the invoice", async () => {
    await switchTo(page, "Farah Khan");
    await openReceivables(page, "₹8,400.00", "₹0.00");
    await main.getByRole("link", { name: "Record a receipt" }).click();
    await pick(page, "Customer", CUSTOMER);
    await fillStable(main.getByLabel("Amount (₹)"), "5000");
    await expect(main.getByLabel(`Amount for ${INVOICE}`)).toHaveValue("5000");
    await main.getByRole("button", { name: "Save receipt" }).click();
    await expect(main.getByRole("heading", { level: 1, name: "RCT-000001" })).toBeVisible();
    await expect(main.getByRole("table", { name: "Invoices covered" }).getByRole("row").filter({ hasText: INVOICE })).toContainText("₹5,000.00");
  });

  await test.step("one piece comes back: a credit note of 840", async () => {
    await switchTo(page, "Neha Kulkarni");
    await page.goto(orderUrl);
    await main.getByRole("button", { name: "Goods back from BO-000001-1" }).click();
    const dialog = page.getByRole("dialog", { name: "Goods back from BO-000001-1" });
    await expect(dialog.getByText("10 can come back")).toBeVisible();
    await dialog.getByLabel(`Pieces back of ${ITEM}`).fill("1");
    await dialog.getByLabel("Note").fill("One size too many");
    await dialog.getByRole("button", { name: "Take goods back" }).click();
    await expect(page.getByText(/^Credit note \S+ for ₹840\.00 is made\.$/)).toBeVisible();
    await expect(dialog).toBeHidden();
    // Back on sale, but the order is not reopened: still 2 set aside, none waiting.
    await expectLine(page, ["12", "2", "0", "10", "0", "1"]);
  });

  await test.step("finance posts the new events and the books agree with 2,560 owed", async () => {
    await switchTo(page, "Farah Khan");
    await openReceivables(page, "₹2,560.00", "₹0.00");
    // Nothing of it is in the books yet, and the page says so.
    await expect(main.getByText("Books differ by ₹2,560.00")).toBeVisible();
    await expect(main.getByText("Books agree", { exact: true })).toHaveCount(0);

    expect(await postNewEvents(page)).toBeGreaterThan(0);
    await openReceivables(page, "₹2,560.00", "₹0.00");
    await expect(main.getByText("Books agree", { exact: true })).toBeVisible();
    const row = main.getByRole("table", { name: "Open invoices" }).getByRole("row").filter({ hasText: INVOICE });
    await expect(row).toContainText("18 Jan");
    await expect(row).toContainText("₹8,400.00");
    await expect(row).toContainText("₹2,560.00");
  });

  await test.step("the margin report for December equals the books", async () => {
    const tb = await trialBalanceTotals(page, "ENZI India");
    expect(tb.debit).toBe(tb.credit);
    await pick(page, "Period", "2026-12");
    // Opening, debit, credit, closing. 1200: 8,400 invoiced; 5,000 received and 840 credited.
    await expect(main.getByRole("row").filter({ hasText: "1200 Trade receivables" })).toContainText(/0\.00\D*8400\.00\D*5840\.00\D*2560\.00/);
    await expect(main.getByRole("row").filter({ hasText: "4020 Sales business" })).toContainText(/0\.00\D*0\.00\D*8000\.00/);
    let sales = 0;
    for (const account of ["4000", "4010", "4020", "4050"]) {
      const { debit, credit } = await moved(main, account);
      sales += credit - debit;
    }
    const cost = await moved(main, "5000");

    await page.goto("/money/journals");
    const search = main.getByRole("searchbox");
    await fillStable(search, "BO-000001");
    await expect(main.getByRole("row").filter({ hasText: "COGS BO-000001-1" })).toContainText("8200.00");
    await expect(main.getByRole("row").filter({ hasText: "COGS return BO-000001-1-R1" })).toContainText("820.00");

    await page.goto("/money/reports?report=margin");
    const table = main.getByRole("table", { name: "Margin (INR, without GST)" });
    await expect(main.getByLabel("From")).toHaveValue("2026-12-01");
    await expect(main.getByLabel("To")).toHaveValue("2026-12-31");
    const total = table.getByRole("row").filter({ hasText: /^Total/ }).getByRole("cell");
    // Every place together is what the accounts say: 4000, 4010 and 4020 less 4050, and 5000.
    await expect(total.nth(2)).toHaveText(sales.toFixed(2));
    await expect(total.nth(3)).toHaveText((cost.debit - cost.credit).toFixed(2));

    await pick(page, main.getByRole("combobox", { name: "Place" }), "Business");
    const figures = ["9", "7200.00", "7380.00", "-180.00", "-2.5%", "9 at standard cost"];
    for (const [i, value] of figures.entries()) await expect(total.nth(i + 1)).toHaveText(value);
  });

  await test.step("on 20 January the invoice is on Needs attention, two days late", async () => {
    await page.clock.setSystemTime(LATER);
    await openLateCustomers(page);
    const late = main.getByRole("link").filter({ hasText: LATE });
    await expect(late).toHaveCount(1);
    await expect(late).toContainText(INVOICE);
    await expect(late).toContainText("Farah Khan");
  });

  await test.step("the item opens a receipt for that customer; the rest is received", async () => {
    await page.goto("/today");
    const card = main.getByLabel("Needs you now");
    const title = card.getByRole("heading", { level: 2 });
    await expect(card).toBeVisible();
    // One card at a time: put the others off until this one is up.
    for (let i = 0; i < 40 && (await title.textContent()) !== LATE; i++) {
      const before = (await title.textContent())!;
      await card.getByRole("button", { name: "Later today" }).click();
      await expect(title).not.toHaveText(before);
    }
    await expect(title).toHaveText(LATE);
    await card.getByRole("link", { name: "Record a receipt" }).click();
    await expect(main.getByRole("heading", { level: 1, name: "Record a receipt" })).toBeVisible();
    await expect(main.getByRole("combobox", { name: "Customer" })).toHaveText(CUSTOMER);
    await expect(main.getByLabel("Date", { exact: true })).toHaveValue("2027-01-20");
    await fillStable(main.getByLabel("Amount (₹)"), "2560");
    await expect(main.getByLabel(`Amount for ${INVOICE}`)).toHaveValue("2560");
    await expect(main.getByText("stays as an advance")).toHaveCount(0);
    await main.getByRole("button", { name: "Save receipt" }).click();
    await expect(main.getByRole("heading", { level: 1, name: "RCT-000002" })).toBeVisible();
  });

  await test.step("the item is gone, nothing is owed and the books still agree", async () => {
    await openLateCustomers(page);
    await expect(main.getByText("Nothing matches those filters.")).toBeVisible();
    await expect(main.getByText(LATE)).toHaveCount(0);
    expect(await postNewEvents(page)).toBeGreaterThan(0);
    await openReceivables(page, "₹0.00", "₹0.00");
    await expect(main.getByText("Nothing is open.")).toBeVisible();
    await expect(main.getByText("Books agree", { exact: true })).toBeVisible();
  });
});
