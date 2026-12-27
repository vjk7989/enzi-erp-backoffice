import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";
import { fillStable, postNewEvents } from "./money";

// Plan E33.11, the whole path of the epic "incoming shipments": a shipment across a border, customs, the arrival, a short
// receipt, the claim on the carrier and its money in the books; then a customer's parcel the courier lost.
//
// Figures by hand. PO-SG-000006: 700 kg at USD 5.20 from Dhaka to Colombo for ENZI Singapore. 400 kg are shipped; 388 arrive
// good and 2 damaged, so 10 are short (not 310, which is what the whole order would give). Claim: 12 × 5.20 = USD 62.40.
// The carrier pays USD 50.00; at the 8 December rate of 1.35 that is SGD 67.50. Parcel SHP-000011: one Drift Crew at
// 3,799.00 with GST, of which 579.51 is IGST and 3,219.49 the price; its last news was on 7 December, 12 days before.

const TODAY = new Date("2026-12-19T10:00:00+05:30");
const ORDER = "PO-SG-000006";
const SHIPMENT = "ISH-000005"; // the seed has four
const CLAIM = "CLM-000001";
const PARCEL = "SHP-000011";
const PAPERS = ["Commercial invoice", "Packing list", "Bill of lading / airway bill", "Certificate of origin", "Customs bill of entry", "Insurance certificate", "Inspection certificate"];

/** Opens a page through the menu on the left, as a person does: the app is never loaded again. */
async function menu(page: Page, module: string, item: string) {
  const nav = page.getByRole("navigation", { name: "Main" });
  const child = nav.getByRole("link", { name: item, exact: true });
  await expect(async () => {
    if (!(await child.isVisible())) await nav.getByRole("link", { name: module, exact: true }).click();
    await expect(child).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await child.click();
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: item })).toBeVisible();
}

/** Back to Today through the menu, so that `switchTo` changes the person without loading the app again. */
async function changePerson(page: Page, name: Parameters<typeof switchTo>[1]) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Today/ }).click();
  await expect(page).toHaveURL(/\/today\/?$/);
  await switchTo(page, name);
}

/** A mark that is gone once the browser loads the app again. */
const setMark = (page: Page) => page.evaluate(() => void ((window as unknown as { e33?: boolean }).e33 = true));
const hasMark = (page: Page) => page.evaluate(() => (window as unknown as { e33?: boolean }).e33 === true);

/** Records the real date of a step on the shipment page; the dialog stays open for the caller. */
async function recordDate(page: Page, step: string, title: string, on: string) {
  await page.getByRole("main").getByRole("group", { name: step, exact: true }).getByRole("button", { name: "Record date" }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await dialog.getByLabel("Date it happened").fill(on);
  await dialog.getByRole("button", { name: "Save date" }).click();
  return dialog;
}

/** Needs attention, narrowed to one kind. */
async function openAttention(page: Page, kind: string) {
  await page.goto("/needs-attention");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^\d+ things need someone$/);
  await pick(page, "What", kind);
}

/** The one journal with this text in the list, opened; its lines are on screen. */
async function openJournal(page: Page, text: string) {
  const main = page.getByRole("main");
  await page.goto("/money/journals");
  await fillStable(main.getByRole("searchbox"), text);
  const row = main.getByRole("table", { name: "Posted journals, newest first" }).getByRole("row").filter({ hasText: text });
  await expect(row).toHaveCount(1);
  await row.getByRole("link").click();
  return main.getByRole("table", { name: "Journal lines" }).getByRole("row");
}

test("E33: a shipment through customs, a short receipt, the claim and its money in the books, and a lost parcel refunded", async ({ page }) => {
  test.setTimeout(300_000);
  const main = page.getByRole("main");
  const pill = (text: string) => main.getByText(text, { exact: true }).first();
  let receiptUrl = "";
  let receiptNo = "";
  let noteNo = "";
  await page.clock.install({ time: TODAY });

  await test.step("sourcing plans 400 of the 700 kg from the order", async () => {
    await signInAs(page, "Aditi Rao");
    await page.goto("/buying/purchase-orders/view?id=po-sg-000006");
    await expect(pill("In production")).toBeVisible();
    await main.getByRole("link", { name: "Plan a shipment" }).click();
    const qty = main.getByLabel(new RegExp(`^Quantity of ${ORDER} `));
    await expect(qty).toHaveValue("700");
    await setMark(page);
    await qty.fill("400");
    await pick(page, "How it travels", "Sea");
    await main.getByLabel("Carrier", { exact: true }).fill("Maersk");
    await main.getByLabel("Transport number (optional)").fill("MAEU-E33");
    await main.getByLabel("Planned departure").fill("2026-12-10");
    await main.getByLabel("Planned landing").fill("2026-12-14");
    await main.getByLabel("Planned customs clearance").fill("2026-12-16");
    await main.getByLabel("Planned arrival").fill("2026-12-18");
    await main.getByRole("button", { name: "Save shipment" }).click();
    await expect(main.getByRole("heading", { level: 1, name: SHIPMENT })).toBeVisible();
    await expect(pill("Planned")).toBeVisible();
  });

  await test.step("the departure moves the order to Shipped", async () => {
    await expect(await recordDate(page, "Departure", "Record the departure", "2026-12-10")).toBeHidden();
    await expect(pill("On the way")).toBeVisible();
    await main.getByRole("link", { name: ORDER, exact: true }).click();
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(pill("Shipped")).toBeVisible();
    await main.getByRole("link", { name: SHIPMENT, exact: true }).click();
    await expect(main.getByRole("heading", { level: 1, name: SHIPMENT })).toBeVisible();
  });

  await test.step("customs cannot be cleared without the bill of entry, and can with it", async () => {
    await expect(await recordDate(page, "Landing", "Record the landing", "2026-12-14")).toBeHidden();
    await expect(pill("Landed")).toBeVisible();
    const refused = await recordDate(page, "Customs clearance", "Record the customs clearance", "2026-12-16");
    await expect(refused.getByRole("alert")).toHaveText("Tick the bill of entry and enter its number before customs can be marked cleared.");
    await refused.getByRole("button", { name: "Not yet" }).click();
    await expect(pill("Landed")).toBeVisible();

    for (const paper of PAPERS) await main.getByRole("checkbox", { name: paper }).check();
    await main.getByLabel("Bill of entry number").fill("BOE-7788");
    await main.getByRole("button", { name: "Save papers" }).click();
    await expect(page.getByText("The papers are saved.")).toBeVisible();
    await expect(main.getByText(/^Missing: /)).toHaveCount(0);
    await expect(await recordDate(page, "Customs clearance", "Record the customs clearance", "2026-12-16")).toBeHidden();
    await expect(pill("Customs cleared")).toBeVisible();
  });

  await test.step("the warehouse sees it on Expected arrivals, one day late, beside what is not shipped", async () => {
    await changePerson(page, "Rajesh Patil");
    await menu(page, "Warehouse", "Expected arrivals");
    const row = main.getByRole("row").filter({ hasText: SHIPMENT });
    await expect(row.getByRole("cell").nth(3)).toHaveText(/^18 Dec/);
    await expect(row.getByRole("cell").nth(4)).toHaveText("1");
    await expect(row.getByRole("cell").nth(5)).toHaveText("Customs cleared");
    await expect(row.getByRole("cell").nth(6)).toHaveText("—");
    // The other 300 kg are due today: not late.
    const rest = main.getByRole("row").filter({ hasText: ORDER }).getByRole("cell");
    await expect(rest.nth(4)).toHaveText("—");
    await expect(rest.nth(5)).toHaveText("Not shipped");
    await row.click();
    await expect(main.getByRole("heading", { level: 1, name: SHIPMENT })).toBeVisible();
  });

  await test.step("the warehouse records the arrival; what the shipment knows is filled in", async () => {
    await main.getByRole("link", { name: `Record arrival for ${ORDER}` }).click();
    await expect(main.getByLabel("Carrier", { exact: true })).toHaveValue("Maersk");
    await expect(main.getByLabel("LR or airway bill number")).toHaveValue("MAEU-E33");
    await expect(main.getByLabel("Bill of entry number (optional)")).toHaveValue("BOE-7788");
    for (const paper of PAPERS) await expect(main.getByRole("checkbox", { name: paper })).toBeChecked();
    await main.getByLabel("Vehicle number").fill("WP-1234");
    await main.getByLabel("Cartons").fill("16");
    await main.getByRole("button", { name: "Record arrival" }).click();
    await expect(main.getByRole("heading", { level: 1, name: /^ARR-/ })).toBeVisible();
    await expect(main.getByText("Documents missing")).toHaveCount(0);
  });

  await test.step("the receipt starts at the 400 shipped, not the 700 ordered; 388 come good and 2 damaged", async () => {
    await main.getByRole("link", { name: "Receive goods" }).click();
    const received = main.getByLabel("Quantity received, line 1");
    await expect(received).toHaveValue("400");
    await expect(main.getByLabel("Shipped per dispatch note, line 1")).toHaveValue("400");
    // One page load since the shipment was planned: the numbers come from clicks alone.
    expect(await hasMark(page)).toBe(true);
    await received.fill("388");
    await main.getByLabel("Damaged, line 1").fill("2");
    await main.getByRole("button", { name: "Post this receipt" }).click();
    await expect(page).toHaveURL(/\/buying\/receipts\/view\/?\?id=/);
    receiptUrl = page.url();
    receiptNo = (await main.getByText(/^GRN-\d{6}$/).first().textContent())!.trim();
    await expect(main.locator("dt", { hasText: /^Short$/ }).locator("xpath=following-sibling::dd[1]")).toHaveText("10");
    await expect(main.locator("dt", { hasText: /^Damaged$/ }).locator("xpath=following-sibling::dd[1]")).toHaveText("2");
    // The warehouse does not claim.
    await expect(main.getByText("No claim is open.")).toBeVisible();
    await expect(main.getByRole("button", { name: "Raise a claim" })).toHaveCount(0);
  });

  await test.step("the shipment is received and off the list; the rest of the order stays on it", async () => {
    await menu(page, "Warehouse", "Expected arrivals");
    await expect(main.getByRole("row").filter({ hasText: ORDER })).toHaveCount(1);
    await expect(main.getByRole("row").filter({ hasText: SHIPMENT })).toHaveCount(0);
    await menu(page, "Buying", "Incoming shipments");
    await main.getByRole("link", { name: SHIPMENT, exact: true }).click();
    await expect(main.getByRole("heading", { level: 1, name: SHIPMENT })).toBeVisible();
    await expect(pill("Received")).toBeVisible();
    const cells = main.getByRole("row").filter({ hasText: ORDER }).getByRole("cell");
    await expect(cells.nth(2)).toHaveText("400 kg");
    await expect(cells.nth(3)).toHaveText("388 kg");
    await expect(cells.nth(4)).toHaveText("0 kg");
  });

  await test.step("finance claims 62.40 from the carrier and the reminder goes", async () => {
    await switchTo(page, "Farah Khan");
    await openAttention(page, "Carrier claims to raise");
    const item = main.getByRole("link").filter({ hasText: `Receipt ${receiptNo} short 10 / damaged 2: claim from the carrier` });
    await expect(item).toHaveCount(1);
    await item.click();
    await main.getByRole("button", { name: "Raise a claim" }).click();
    const dialog = page.getByRole("dialog", { name: "Raise a claim" });
    await expect(dialog.getByLabel("Against (carrier, insurer or courier)")).toHaveValue("Maersk");
    await expect(dialog.getByLabel("Value claimed (USD)")).toHaveValue("62.4");
    await dialog.getByRole("button", { name: "Save claim" }).click();
    await expect(dialog).toBeHidden();
    await expect(main.getByText(CLAIM, { exact: true })).toBeVisible();

    await openAttention(page, "Carrier claims to raise");
    // GRN-000018 of the seed is still there, so the list has loaded.
    await expect(main.getByText(/^Receipt GRN-000018 short 2/)).toBeVisible();
    await expect(item).toHaveCount(0);
  });

  await test.step("the carrier pays 50.00; more than was claimed is refused", async () => {
    await page.goto(receiptUrl);
    await main.getByRole("button", { name: "Record money" }).click();
    const dialog = page.getByRole("dialog", { name: `Record money for ${CLAIM}` });
    await expect(dialog.getByLabel("Date it came")).toHaveValue("2026-12-19");
    await dialog.getByLabel("Amount that came (USD)").fill("62.41");
    await dialog.getByRole("button", { name: "Save money" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(/^At most .*62\.40 was claimed\.$/);
    await dialog.getByLabel("Amount that came (USD)").fill("50");
    await dialog.getByRole("button", { name: "Save money" }).click();
    await expect(dialog).toBeHidden();
    await expect(main.getByText(/^Recovered .*50\.00 on 19 Dec/)).toBeVisible();
    await expect(main.getByText(/^When the bank statement shows this money, match it to this entry\./)).toBeVisible();

    await page.goto("/money/claims");
    const row = main.getByRole("row").filter({ hasText: CLAIM });
    await expect(row).toContainText(`Receipt ${receiptNo}`);
    await expect(row).toContainText("62.40");
    await expect(row).toContainText("50.00");
    await expect(row).toContainText("Recovered");
  });

  await test.step("support marks a parcel lost after 12 days without news and refunds it", async () => {
    await switchTo(page, "Neha Kulkarni");
    await openAttention(page, "Parcels without news");
    const news = main.getByRole("link").filter({ hasText: `No news for 12 days: ask the courier (shipment ${PARCEL} ` });
    await expect(news).toHaveCount(1);
    await news.click();
    await main.getByRole("button", { name: "Mark as lost" }).click();
    await expect(main.getByRole("alert")).toBeVisible();
    await expect(pill("Shipped")).toBeVisible();
    await main.getByLabel("Why the parcel is lost").fill("The courier cannot find it");
    await main.getByRole("button", { name: "Mark as lost" }).click();
    await expect(main.getByText("Lost by the courier.")).toBeVisible();
    // The claim on the courier would be the invoice total; the refund does not wait for it.
    await main.getByRole("button", { name: "Raise a claim" }).click();
    const dialog = page.getByRole("dialog", { name: "Raise a claim" });
    await expect(dialog.getByLabel("Value claimed (INR)")).toHaveValue("3799");
    await dialog.getByRole("button", { name: "Not yet" }).click();

    await main.getByRole("link", { name: "Open the return to refund the customer" }).click();
    await expect(main.getByText("Lost by the courier, nothing comes back.")).toBeVisible();
    await main.getByRole("button", { name: "Refund as store credit" }).click();
    await expect(pill("Refunded")).toBeVisible();
    await expect(main.locator("dt", { hasText: /^Store credit$/ }).locator("xpath=following-sibling::dd[1]")).toHaveText(/^₹3,799(\.00)?$/);
    const note = main.locator("dt", { hasText: /^Credit note$/ }).locator("xpath=following-sibling::dd[1]");
    await expect(note).toHaveText(/\d$/);
    noteNo = (await note.textContent())!.trim();

    await openAttention(page, "Parcels without news");
    await expect(news).toHaveCount(0);
  });

  await test.step("finance posts: Dr 1100 and Cr 4200 for the claim, the usual credit note for the parcel", async () => {
    await switchTo(page, "Farah Khan");
    expect(await postNewEvents(page)).toBeGreaterThan(0);

    const recovery = await openJournal(page, CLAIM);
    await expect(recovery).toHaveCount(3); // the header and two lines
    await expect(recovery.filter({ hasText: /^1100 / }).getByRole("cell").nth(1)).toHaveText("67.50");
    await expect(recovery.filter({ hasText: /^1100 / }).getByRole("cell").nth(3)).toHaveText("USD 50.00");
    await expect(recovery.filter({ hasText: /^4200 / }).getByRole("cell").nth(2)).toHaveText("67.50");
    await expect(main.locator("dt", { hasText: /^Company$/ }).locator("xpath=following-sibling::dd[1]")).toHaveText("ENZI Singapore");

    const credit = await openJournal(page, noteNo);
    await expect(credit).toHaveCount(4);
    await expect(credit.filter({ hasText: /^4050 / }).getByRole("cell").nth(1)).toHaveText("3219.49");
    await expect(credit.filter({ hasText: /^2220 / }).getByRole("cell").nth(1)).toHaveText("579.51");
    await expect(credit.filter({ hasText: /^2400 / }).getByRole("cell").nth(2)).toHaveText("3799.00");
  });
});
