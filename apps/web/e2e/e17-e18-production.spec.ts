import { type Locator, type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";
import { rowWith } from "./making";
import { fillStable, postNewEvents } from "./money";

// Epics E17 + E18 (docs/bmad/epics/e17-e18-production-jobwork.md §6 E18.5 AC5-AC6): the production need in Suggested buys,
// PO-IN-000222 planned "With embroidery", cut, two jobbers, the challan, receive and close short, Job work, a jobber bill recorded
// and approved by finance, and its posting (Dr 1330 Work in progress). Key refusals on the way: 491 when 490 are ready, the same
// jobber bill number again, and no Send button without production.manage.

const SUGGESTED = "/buying/suggested-buys";
const BILLS = "/buying/jobber-bills";

/** The text of one column of a table row, found by its header. */
async function cellOf(table: Locator, row: Locator, header: string) {
  const headers = (await table.getByRole("columnheader").allTextContents()).map((h) => h.trim());
  const i = headers.findIndex((h) => h.startsWith(header));
  expect(i, `column ${header}`).toBeGreaterThanOrEqual(0);
  return row.getByRole("cell").nth(i);
}

async function jerseyNeed(page: Page, production: string, buy: string) {
  const main = page.getByRole("main");
  await page.goto(SUGGESTED);
  await expect(main.getByRole("heading", { level: 1, name: "Suggested buys" })).toBeVisible();
  const table = main.getByRole("table").first();
  const row = table.getByRole("row").filter({ hasText: "FAB-JER-EMB" });
  await expect(row).toHaveCount(1);
  await expect(await cellOf(table, row, "For production")).toHaveText(production);
  await expect(main.getByLabel("Buy quantity for FAB-JER-EMB")).toHaveValue(buy);
}

/** Opens a dialog from a button, clicking again until it shows (a click before hydration does nothing). */
async function openDialog(page: Page, button: Locator, name: string) {
  const dialog = page.getByRole("dialog", { name });
  await expect(async () => {
    if (!(await dialog.isVisible())) await button.click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return dialog;
}

async function reportCut(page: Page, i: string, g: string, r: string) {
  const main = page.getByRole("main");
  const dialog = await openDialog(page, main.getByRole("button", { name: "Report progress" }), "Report progress");
  await pick(page, dialog.getByRole("combobox", { name: "Stage" }), "Cut");
  await dialog.getByLabel("In", { exact: true }).fill(i);
  await dialog.getByLabel("Good", { exact: true }).fill(g);
  await dialog.getByLabel("Rejected", { exact: true }).fill(r);
  await dialog.getByRole("button", { name: "Save report" }).click();
  await expect(dialog).toBeHidden();
}

async function send(page: Page, jobber: string, qty: string, rate?: string) {
  const main = page.getByRole("main");
  const dialog = await openDialog(page, main.getByRole("button", { name: "Send embroidery pieces to a jobber" }), "Send embroidery pieces");
  await pick(page, dialog.getByRole("combobox", { name: "Jobber" }), jobber);
  await fillStable(dialog.getByLabel("Pieces to send"), qty);
  if (rate !== undefined) await fillStable(dialog.getByLabel("Rate per piece (₹)"), rate);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  return dialog;
}

async function receive(page: Page, challan: string, good: string, rejected: string, closeReason?: string) {
  const main = page.getByRole("main");
  const dialog = await openDialog(page, main.getByRole("button", { name: `Receive ${challan}` }), `Receive ${challan}`);
  await fillStable(dialog.getByLabel("Good pieces"), good);
  await fillStable(dialog.getByLabel("Rejected pieces"), rejected);
  if (closeReason !== undefined) {
    await dialog.getByLabel("Close this job; pieces not received are lost").check();
    await fillStable(dialog.getByLabel("Why are pieces missing?"), closeReason);
  }
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function recordBill(page: Page, challan: string, ref: string) {
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Not billed yet" });
  const tick = table.getByRole("checkbox", { name: `Select ${challan}` });
  await expect(async () => {
    if (!(await tick.isChecked())) await tick.click();
    await expect(tick).toBeChecked({ timeout: 1_000 });
  }).toPass();
  const dialog = await openDialog(page, main.getByRole("button", { name: "Record bill" }), "Record a jobber bill");
  await fillStable(dialog.getByLabel("Jobber's bill number"), ref);
  await dialog.getByRole("button", { name: "Record bill" }).click();
  return dialog;
}

test("production need → plan → cut → send to two jobbers → challan → receive and close short → job work → jobber bill → posting", async ({ page }) => {
  test.setTimeout(360_000);
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");

  // 1. The seeded production need: FAB-JER-EMB 80 for production, Buy 1,967 (the 800 m on order count as 173.913 kg).
  await jerseyNeed(page, "80", "1967");

  // 2. Plan production on PO-IN-000222 (1:2:2:1, With embroidery, Stock): the need grows by 336 to 416, Buy 2,303.
  await page.goto("/making/production-orders/new");
  await pick(page, "Job-work order line", /^PO-IN-000222 · /);
  await pick(page, "Stage list", /^With embroidery/);
  await pick(page, "Made for", "Stock");
  for (const s of ["XS", "XXL"]) await main.getByLabel(`${s} parts`, { exact: true }).fill("0");
  for (const [s, p] of Object.entries({ S: "1", M: "2", L: "2", XL: "1" })) await main.getByLabel(`${s} parts`, { exact: true }).fill(p);
  await expect(main.locator('p[aria-live="polite"]').filter({ hasText: /^Total/ })).toHaveText("Total 1200 of 1200");
  await main.getByRole("button", { name: "Plan production", exact: true }).click();
  await expect(page).toHaveURL(/\/making\/production-orders\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/^PRD-\d{6}$/);
  const orderUrl = page.url();
  await jerseyNeed(page, "416", "2303");

  // 3. Cut 1,200 in, 1,190 good, 10 rejected: embroidery is ready for 1,190.
  await page.goto(orderUrl);
  const board = main.getByRole("region", { name: "Stage board" });
  await expect(board).toBeVisible();
  await reportCut(page, "1200", "1190", "10");
  const embroidery = board.getByLabel("Embroidery stage", { exact: true });
  await expect(embroidery).toContainText("Ready: 1,190");

  // 4. 700 to Threadline at ₹6; 491 to Kavya is refused; 490 at ₹6.50 is sent. Ready 0, 1,190 out.
  await expect(await send(page, "Threadline Embroidery Tiruppur", "700", "6")).toBeHidden();
  const refused = await send(page, "Kavya Apparels Tiruppur", "491", "6.50");
  await expect(refused.getByRole("alert")).toHaveText("Only 490 pieces are ready for embroidery, so 491 cannot be sent.");
  await fillStable(refused.getByLabel("Pieces to send"), "490");
  await refused.getByRole("button", { name: "Send", exact: true }).click();
  await expect(refused).toBeHidden();
  await expect(embroidery).toContainText("Ready: 0");
  await expect(embroidery).toContainText("Out with jobbers: 1,190");
  const jobs = embroidery.getByRole("table", { name: "Jobs for embroidery" });
  await expect(rowWith(page, jobs, "JWC-000001")).toContainText("Threadline Embroidery Tiruppur");
  await expect(rowWith(page, jobs, "JWC-000002")).toContainText("Kavya Apparels Tiruppur");

  // 5. The challan JWC-000001: 700 pieces worth ₹5,74,000.00.
  await jobs.getByRole("link", { name: "JWC-000001" }).click();
  await expect(page).toHaveURL(/\/making\/job-work\/challan\/?\?order=.+&job=/);
  await expect(page.getByRole("heading", { level: 1, name: "Delivery challan for job work" })).toBeVisible();
  const goods = page.getByRole("table", { name: "Goods sent" });
  await expect(goods).toContainText("700");
  await expect(goods).toContainText("₹5,74,000.00");

  // 6. Receive 690 good and 8 rejected, then close the 2 left short. Stitch is ready for 690.
  await page.goto(orderUrl);
  await receive(page, "JWC-000001", "690", "8");
  await receive(page, "JWC-000001", "0", "0", "Lost in transit");
  await expect(main.getByRole("button", { name: "Receive JWC-000001" })).toHaveCount(0);
  await expect(board.getByLabel("Stitch stage", { exact: true })).toContainText("Ready: 690");
  await expect(embroidery).toContainText("Out with jobbers: 490");

  // 7. Job work lists JWC-000002 with 490 out; the closed JWC-000001 is gone.
  await page.goto("/making/job-work");
  await expect(main.getByRole("heading", { level: 1, name: "Job work" })).toBeVisible();
  const out = main.getByRole("table", { name: "Out with jobbers" });
  const kavya = rowWith(page, out, "JWC-000002");
  await expect(kavya).toHaveCount(1);
  await expect(await cellOf(out, kavya, "Out")).toHaveText("490");
  await expect(rowWith(page, out, "JWC-000001")).toHaveCount(0);

  // A second Threadline job (10 more cut, sent at the pre-filled ₹6, all back good) for the duplicate-number refusal below.
  await page.goto(orderUrl);
  await reportCut(page, "10", "10", "0");
  await expect(embroidery).toContainText("Ready: 10");
  const second = await openDialog(page, main.getByRole("button", { name: "Send embroidery pieces to a jobber" }), "Send embroidery pieces");
  await pick(page, second.getByRole("combobox", { name: "Jobber" }), "Threadline Embroidery Tiruppur");
  await expect(second.getByLabel("Rate per piece (₹)")).toHaveValue("6");
  await fillStable(second.getByLabel("Pieces to send"), "10");
  await second.getByRole("button", { name: "Send", exact: true }).click();
  await expect(second).toBeHidden();
  await receive(page, "JWC-000003", "10", "0");

  // Refusal: a user without production.manage sees the board but no Send button.
  await switchTo(page, "Kabir Menon");
  await expect(main.getByRole("region", { name: "Stage board" })).toBeVisible();
  await expect(main.getByRole("button", { name: /^Send .* pieces to a jobber$/ })).toHaveCount(0);
  await expect(main.getByRole("button", { name: /^Receive JWC-/ })).toHaveCount(0);

  // 8. Finance records TE/118 for JWC-000001 (₹4,347.00) and approves it.
  await switchTo(page, "Farah Khan");
  await page.goto(BILLS);
  await expect(main.getByRole("heading", { level: 1, name: "Jobber bills" })).toBeVisible();
  const notBilled = main.getByRole("table", { name: "Not billed yet" });
  await expect(await cellOf(notBilled, rowWith(page, notBilled, "JWC-000001"), "Good back")).toHaveText("690");
  await expect(rowWith(page, notBilled, "JWC-000002")).toHaveCount(0);
  const record = await recordBill(page, "JWC-000001", "TE/118");
  await expect(record).toBeHidden();
  const billsTable = main.getByRole("table", { name: "Jobber bills" });
  const jb1 = rowWith(page, billsTable, "JB-000001");
  await expect(jb1).toContainText("TE/118");
  await expect(jb1).toContainText("₹4,347.00");
  await expect(jb1).toContainText("Recorded");
  await expect(rowWith(page, notBilled, "JWC-000001")).toHaveCount(0);
  await main.getByRole("button", { name: "Approve JB-000001" }).click();
  await expect(jb1).toContainText("Approved");
  await expect(main.getByRole("button", { name: "Approve JB-000001" })).toHaveCount(0);

  // Refusal: the same Threadline bill number again (other job) is refused, and nothing is saved.
  const dup = await recordBill(page, "JWC-000003", "TE/118");
  await expect(dup.getByRole("alert")).toHaveText("Threadline Embroidery Tiruppur bill TE/118 is already recorded as JB-000001.");
  await dup.getByRole("button", { name: "Cancel" }).click();
  await expect(dup).toBeHidden();
  await expect(rowWith(page, billsTable, "JB-000002")).toHaveCount(0);
  await expect(rowWith(page, notBilled, "JWC-000003")).toHaveCount(1);

  // 9. Post new events: the IN journal for JB-000001 debits 1330 Work in progress 4,140.00.
  await postNewEvents(page);
  await page.goto("/money/journals");
  await expect(main.getByRole("heading", { level: 1, name: "Journals" })).toBeVisible();
  await fillStable(main.getByLabel("Search the table"), "JB-000001");
  const journal = main.getByRole("row").filter({ has: page.getByRole("cell", { name: "JB-000001 approved", exact: true }) });
  await expect(journal).toHaveCount(1);
  await journal.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/money\/journals\/view\/?\?id=JE-IN-/);
  const lines = main.getByRole("table", { name: "Journal lines" });
  // The journal view shows amounts without grouping (as in money-posting.spec.ts): Account, Debit, Credit.
  const line = (account: string) => lines.getByRole("row").filter({ has: page.getByRole("cell", { name: new RegExp(`^${account} `) }) });
  await expect(line("1330")).toHaveCount(1);
  await expect(line("1330").getByRole("cell").nth(0)).toHaveText("1330 Work in progress");
  await expect(line("1330").getByRole("cell").nth(1)).toHaveText("4140.00");
  await expect(line("1400").getByRole("cell").nth(1)).toHaveText("207.00");
  await expect(line("2500").getByRole("cell").nth(2)).toHaveText("4347.00");
});
