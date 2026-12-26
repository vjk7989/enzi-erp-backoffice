import { type Page } from "@playwright/test";
import { expect, pick, reload, signInAs, switchTo, test } from "./flow";
import { fillStable, postNewEvents } from "./money";

// Plan E31.11: the five acceptance checks of the stock and money fixes, through the real screens.

/** The app's today, so the seeded periods are open whenever the test runs (the browser clock only). */
const pinDate = (page: Page) => page.clock.install({ time: new Date("2026-12-15T10:00:00+05:30") });

const XS = "Flex Jogger · Charcoal · XS";
const JOGGER = "Flex Jogger · Sage · M";

/** The SKU page's row of a place, as cells: Ready, Reserved, Held, Awaiting, Rejected, Rework, On the way, Buffer, Sellable. */
async function placeRow(page: Page, skuId: string, place: string) {
  await page.goto(`/stock/sku/view?id=${skuId}`);
  return page
    .getByRole("main")
    .getByRole("table", { name: "Pieces per place and state" })
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: place, exact: true }) })
    .first()
    .getByRole("cell");
}

/**
 * QC rejects the 20 XS joggers still waiting on GRN-000018; the founder raises a goods return for them and the 3 rejected M
 * and sends it. Leaves the founder signed in. The send is posted once.
 */
async function rejectAndReturn(page: Page) {
  const main = page.getByRole("main");
  await signInAs(page, "Meera Iyer");
  await page.goto("/stock/inspection");
  const reject = main.getByRole("button", { name: `Reject ${XS} Awaiting inspection` });
  await expect(reject).toBeVisible();
  await reject.click();
  const reason = page.getByRole("dialog");
  await pick(page, reason.getByRole("combobox", { name: "Defect type" }), "Stain or dirt mark");
  await reason.getByRole("button", { name: "Save", exact: true }).click();
  await expect(reason).toBeHidden();
  await expect(reject).toHaveCount(0);

  await switchTo(page, "Sujith");
  await expect(await placeRow(page, "sku-flex-jogger-charcoal-xs", "Bhiwandi warehouse")).toContainText(["11", "0", "0", "0", "20"]);

  await page.goto("/buying/returns/new?po=po-in-000225&receipt=rcp-000018");
  await fillStable(main.getByLabel(/^Quantity for /), "23");
  await main.getByRole("button", { name: "Raise goods return" }).click();
  await expect(page).toHaveURL(/\/buying\/returns\/view\/?\?id=/);
  const noteUrl = page.url();
  const note = (await main.getByText(/^GRT-\d{6}$/).textContent())!;

  // Everything else is posted first, so the next run posts only what the send adds.
  await postNewEvents(page);
  await page.goto(noteUrl);
  await main.getByRole("button", { name: "Mark as sent" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("23 of 23 raised")).toBeVisible();
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByText("Sent from")).toBeVisible();

  await expect(await placeRow(page, "sku-flex-jogger-charcoal-xs", "Bhiwandi warehouse")).toContainText(["11", "0", "0", "0", "0"]);
  // One posting: India pays its suppliers through Singapore, so it is one entry in each book (IN payable, SG intercompany).
  expect(await postNewEvents(page)).toBe(2);
  await page.goto("/money/journals");
  await fillStable(main.getByRole("searchbox", { name: "Search the table" }), `${note} sent`);
  const posted = main.getByRole("row").filter({ hasText: `${note} sent` });
  await expect(posted).toHaveCount(2);
  await expect(posted.filter({ hasText: /JE-IN-/ })).toHaveCount(1);
  await expect(posted.filter({ hasText: /JE-SG-.*\(Singapore, for co-in\)/ })).toHaveCount(1);
}

test("1. QC rejects garments on GRN-000018; the return is sent, stock falls and it posts once", async ({ page }) => {
  test.setTimeout(240_000);
  await pinDate(page);
  await rejectAndReturn(page);
});

test("2. replenishment creates a transfer and does not suggest it again", async ({ page }) => {
  const main = page.getByRole("main");
  await pinDate(page);
  await signInAs(page, "Rajesh Patil");
  await page.goto("/stock/replenishment");
  const sku = "Pace Tee · Ember · L";
  const store = "Delhi Khan Market store";
  const search = main.getByRole("searchbox", { name: "Search the table" });
  const row = main
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: store, exact: true }) })
    .filter({ has: page.getByRole("cell", { name: sku, exact: true }) });
  await fillStable(search, sku);
  await expect(row).toHaveCount(1);
  // The warehouse can send all that is needed, so nothing is left to suggest afterwards.
  const need = (await row.getByRole("cell").nth(3).textContent())!.trim();
  await expect(row.getByRole("spinbutton")).toHaveValue(need);
  await row.getByRole("checkbox", { name: `Select ${sku} for ${store}` }).check();
  await main.getByRole("button", { name: "Create transfers" }).click();
  await expect(main.getByRole("status").filter({ hasText: "Requested:" }).getByRole("link", { name: /^TR-\d{6}$/ })).toBeVisible();

  await reload(page);
  await fillStable(search, sku);
  await expect(main.getByRole("table")).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("3. finance rejects an invoice and enters its number again; finance is refused on account 2000", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  await pinDate(page);
  await signInAs(page, "Farah Khan");
  await page.goto("/buying/invoices/view?id=inv-000006");
  await expect(main.getByRole("heading", { level: 1 })).toContainText("MT-4466");
  await main.getByRole("button", { name: "Reject", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Reject the invoice?" });
  await dialog.getByLabel("Why is it rejected?").fill("Wrong rate; the supplier will send it again.");
  await dialog.getByRole("button", { name: "Reject it" }).click();
  await expect(main.getByText("Rejected: Wrong rate; the supplier will send it again.")).toBeVisible();

  await page.goto("/buying/invoices/new?po=po-in-000205");
  await fillStable(main.getByLabel("Number on their invoice"), "MT-4466");
  await main.getByRole("button", { name: "Match it to the order" }).click();
  await expect(page).toHaveURL(/\/buying\/invoices\/view\/?\?id=(?!inv-000006)/);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/Invoice MT-4466 from .+ matches the order and the delivery/);

  // Finance is not offered 2000. A founder's draft that uses it is refused by name when finance posts it.
  await switchTo(page, "Sujith");
  await page.goto("/money/journals/manual");
  await fillStable(main.getByLabel("Memo", { exact: true }), "Correct payables");
  await pick(page, "Account 1", "2000 Trade payables");
  await fillStable(main.locator("#mj-amt-0"), "10");
  await pick(page, "Account 2", "3000 Share capital");
  await pick(page, main.locator("#mj-side-1"), "Credit");
  await fillStable(main.locator("#mj-amt-1"), "10");
  await main.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/money\/journals\/?$/);

  await switchTo(page, "Farah Khan");
  await main.getByRole("link", { name: "Correct payables" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Edit draft journal" })).toBeVisible();
  await main.getByRole("combobox", { name: "Account 2" }).click();
  await expect(page.getByRole("option", { name: "3000 Share capital" })).toBeVisible();
  await expect(page.getByRole("option", { name: "2000 Trade payables" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await main.getByRole("button", { name: "Post journal" }).click();
  await expect(main.getByRole("alert")).toHaveText("Only the founder can post to 2000 Trade payables.");
});

test("4. a store return waits in Inspection until it is passed", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  const status = main.getByText(/^(Requested|Picked|On the way|Received)$/).first();
  const warehouse = () => placeRow(page, "sku-flex-jogger-sage-m", "Bhiwandi warehouse");
  await pinDate(page);
  await signInAs(page, "Sujith");
  await expect(await warehouse()).toContainText(["16", "1", "0", "0"]);

  await page.goto("/stock/transfers/new");
  await pick(page, "From", "Mumbai Bandra store");
  await pick(page, "To", "Bhiwandi warehouse");
  await pick(page, "SKU", JOGGER);
  await fillStable(main.getByLabel("Quantity"), "2");
  await main.getByRole("button", { name: "Request the transfer" }).click();
  await expect(page).toHaveURL(/\/stock\/transfers\/view\/?\?id=/);
  const number = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  await main.getByRole("button", { name: "Pick", exact: true }).click();
  await expect(status).toHaveText("Picked");
  await main.getByRole("button", { name: "Dispatch" }).click();
  await expect(status).toHaveText("On the way");
  await main.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(status).toHaveText("Received");

  // Waiting, not ready: ready stays at 16.
  await expect(await warehouse()).toContainText(["16", "1", "0", "2"]);

  await page.goto("/stock/inspection");
  await expect(main.getByRole("heading", { level: 2, name: number })).toBeVisible();
  const pass = main.getByRole("table", { name: `Stock waiting on ${number}` }).getByRole("button", { name: `Pass ${JOGGER} Awaiting inspection` });
  await pass.click();
  await expect(main.getByRole("heading", { level: 2, name: number })).toHaveCount(0);
  await expect(await warehouse()).toContainText(["18", "1", "0", "0"]);
});

test("5. a landed cost after a sale shows a cost of sales (5000) line", async ({ page }) => {
  test.setTimeout(300_000);
  const main = page.getByRole("main");
  await pinDate(page);
  // 20 XS arrived; after the return 45 - 20 = 25 India XS are left. Selling Bandra's 6 leaves 19, so 1 of the received 20 is gone.
  await rejectAndReturn(page);

  await switchTo(page, "Priya Nair");
  await page.goto("/selling/till");
  await main.getByRole("radio", { name: "Flex Jogger" }).click();
  await main.getByRole("radio", { name: "Charcoal" }).click();
  const size = main.getByRole("listitem").filter({ has: page.getByRole("button", { name: "XS", exact: true }) });
  await expect(size).toContainText("6 ready here");
  for (let i = 0; i < 6; i++) await size.getByRole("button", { name: "XS", exact: true }).click();
  await expect(main.getByText(`${XS} × 6`)).toBeVisible();
  await main.getByRole("button", { name: "Take payment" }).click();
  const tender = page.getByRole("dialog", { name: "Take payment" });
  const total = /Total to pay (.*)$/.exec((await tender.getByText(/^Total to pay /).textContent())!)![1];
  await tender.getByLabel("Card (₹)").fill(total.replace(/[^\d.]/g, ""));
  await tender.getByRole("button", { name: "Complete sale" }).click();
  await expect(page).toHaveURL(/\/selling\/sales\/view\/?\?id=/);

  await switchTo(page, "Farah Khan");
  await postNewEvents(page);
  await page.goto("/money/landed-costs/new?receipt=rcp-000018");
  await expect(main.getByRole("heading", { level: 1, name: "New landed cost" })).toBeVisible();
  await main.getByRole("button", { name: "Remove" }).nth(1).click();
  await pick(page, main.locator("#lc-ccy-0"), "INR");
  await pick(page, main.locator("#lc-payer-0"), "ENZI India");
  await fillStable(main.getByLabel("Amount 1"), "1000");
  await fillStable(main.getByLabel(/\(kg\)$/), "90");
  // XS's share of ₹1,000 is 20/300; 1 of those 20 is gone.
  await expect(main.getByText(/goes to cost of sales/)).toHaveText("₹3.33 goes to cost of sales, because 1 of the 300 received are gone.");
  await main.getByRole("button", { name: "Save as draft" }).click();
  await expect(page).toHaveURL(/\/money\/landed-costs\/view\/?\?id=/);
  await main.getByRole("button", { name: "Post to the books" }).click();
  await main.getByRole("link", { name: /^JE-IN-2627-\d{6}$/ }).click();
  await expect(main.getByRole("row").filter({ hasText: /^5000 / })).toContainText("3.33");
});
