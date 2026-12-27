import { type Locator, type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test, viewUrl } from "./flow";
import { makingUrl, openTab, rowWith } from "./making";
import { fillStable, postNewEvents } from "./money";

// Epic E19 (docs/bmad/epics/e19-wip-cost-sheet.md §6 E19.5 AC3-AC4): the cost sheet's suggested MRP, PRD-000005 planned, cut, sent to two
// jobbers, received and closed short, 100 kg jersey issued, JB-000001 approved and posted, the Work in progress page, the write-off
// (refused while JWC-000002 is out), and the two journals it posts. Refusals: no Write off button for sourcing, a blank reason.

const NOT_OUT = "Pieces are still out with jobbers on JWC-000002: receive them or close the job short first.";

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

async function send(page: Page, jobber: string, qty: string, rate: string) {
  const main = page.getByRole("main");
  const dialog = await openDialog(page, main.getByRole("button", { name: "Send embroidery pieces to a jobber" }), "Send embroidery pieces");
  await pick(page, dialog.getByRole("combobox", { name: "Jobber" }), jobber);
  await fillStable(dialog.getByLabel("Pieces to send"), qty);
  await fillStable(dialog.getByLabel("Rate per piece (₹)"), rate);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function receive(page: Page, challan: string, good: string, rejected: string, closeReason: string) {
  const main = page.getByRole("main");
  const dialog = await openDialog(page, main.getByRole("button", { name: `Receive ${challan}` }), `Receive ${challan}`);
  await fillStable(dialog.getByLabel("Good pieces"), good);
  await fillStable(dialog.getByLabel("Rejected pieces"), rejected);
  await dialog.getByLabel("Close this job; pieces not received are lost").check();
  await fillStable(dialog.getByLabel("Why are pieces missing?"), closeReason);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function openWriteOff(page: Page, order: string) {
  const main = page.getByRole("main");
  await page.goto("/making/wip");
  await expect(main.getByRole("heading", { level: 1, name: "Work in progress" })).toBeVisible();
  return openDialog(page, main.getByRole("button", { name: `Write off ${order}` }), `Write off ${order}`);
}

/** Opens a journal from the journals list by its source label and returns its lines table. */
async function openJournal(page: Page, label: string) {
  const main = page.getByRole("main");
  await page.goto("/money/journals");
  await expect(main.getByRole("heading", { level: 1, name: "Journals" })).toBeVisible();
  await fillStable(main.getByLabel("Search the table"), label);
  const row = main.getByRole("row").filter({ hasText: label });
  await expect(row).toHaveCount(1);
  await row.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/money\/journals\/view\/?\?id=JE-IN-/);
  return main.getByRole("table", { name: "Journal lines" });
}

test("cost sheet price → PRD-000005 with two jobbers → bill posted → WIP page → refused write-off → write-off → two journals", async ({ page }) => {
  test.setTimeout(480_000);
  const main = page.getByRole("main");
  const fact = (label: string) => main.locator('[data-slot="fact-cell"]').filter({ has: page.getByText(label, { exact: true }) }).locator("dd").first();

  // 1. The founder reads the Pace Tee v1 Ember price; job work 6 adds ₹100.
  await signInAs(page, "Sujith");
  await page.goto(makingUrl("tech-packs", "tp-pace-tee-v1"));
  await expect(main.getByRole("heading", { level: 1, name: "Pace Tee v1" })).toBeVisible();
  await openTab(main.getByRole("tablist", { name: "Tech pack views" }), "Cost sheet");
  await expect(main.getByRole("tab", { name: "Ember" })).toHaveAttribute("aria-selected", "true");
  await expect(fact("Suggested MRP")).toHaveText("₹1,199.00");
  await expect(fact("GST in MRP")).toHaveText("5% · ₹57.10");
  await expect(fact("Margin at suggested MRP")).toHaveText("75.6%");
  await fillStable(main.locator("#cs-jobwork"), "6");
  await expect(fact("Suggested MRP")).toHaveText("₹1,299.00");

  // 2. Sourcing plans PRD-000005 on PO-IN-000222, cuts, sends 700 + 490, receives 690/8 and closes short, issues 100 kg of jersey.
  await switchTo(page, "Aditi Rao");
  await page.goto("/making/production-orders/new");
  await pick(page, "Job-work order line", /^PO-IN-000222 · /);
  await pick(page, "Stage list", /^With embroidery/);
  await pick(page, "Made for", "Stock");
  for (const s of ["XS", "XXL"]) await main.getByLabel(`${s} parts`, { exact: true }).fill("0");
  for (const [s, p] of Object.entries({ S: "1", M: "2", L: "2", XL: "1" })) await main.getByLabel(`${s} parts`, { exact: true }).fill(p);
  await expect(main.locator('p[aria-live="polite"]').filter({ hasText: /^Total/ })).toHaveText("Total 1200 of 1200");
  await main.getByRole("button", { name: "Plan production", exact: true }).click();
  await expect(page).toHaveURL(/\/making\/production-orders\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1, name: "PRD-000005" })).toBeVisible();
  const orderUrl = page.url();

  await reportCut(page, "1200", "1190", "10");
  await send(page, "Threadline Embroidery Tiruppur", "700", "6");
  await send(page, "Kavya Apparels Tiruppur", "490", "6.50");
  await receive(page, "JWC-000001", "690", "8", "Lost in transit");

  await page.goto(viewUrl("purchase-orders", "po-in-000222"));
  const components = main.getByLabel("Materials supplied by ENZI", { exact: true });
  const issue = await openDialog(page, components.getByRole("button", { name: "Issue materials" }), "Issue materials");
  await fillStable(issue.getByLabel(/^Single jersey 180 gsm in Ember \(to issue /), "100");
  await issue.getByLabel("From").selectOption({ label: "Bhiwandi warehouse" });
  await issue.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(issue).toBeHidden();

  // 3. Finance records and approves JB-000001, then posts.
  await switchTo(page, "Farah Khan");
  await page.goto("/buying/jobber-bills");
  const notBilled = main.getByRole("table", { name: "Not billed yet" });
  const tick = notBilled.getByRole("checkbox", { name: "Select JWC-000001" });
  await expect(async () => {
    if (!(await tick.isChecked())) await tick.click();
    await expect(tick).toBeChecked({ timeout: 1_000 });
  }).toPass();
  const record = await openDialog(page, main.getByRole("button", { name: "Record bill" }), "Record a jobber bill");
  await fillStable(record.getByLabel("Jobber's bill number"), "TE/118");
  await record.getByRole("button", { name: "Record bill" }).click();
  await expect(record).toBeHidden();
  await main.getByRole("button", { name: "Approve JB-000001" }).click();
  await expect(rowWith(page, main.getByRole("table", { name: "Jobber bills" }), "JB-000001")).toContainText("Approved");
  await postNewEvents(page);

  // 4. Making › Work in progress: PRD-000005 at cost, and 1330 agrees with the job work.
  await switchTo(page, "Aditi Rao");
  await page.goto("/making/wip");
  await expect(main.getByRole("heading", { level: 1, name: "Work in progress" })).toBeVisible();
  const table = main.getByRole("table", { name: "Work in progress" });
  const row = rowWith(page, table, "PRD-000005").or(table.getByRole("row").filter({ has: page.getByRole("link", { name: "PRD-000005" }) }));
  await expect(row).toContainText("₹1,43,520.00");
  await expect(row).toContainText("₹4,140.00");
  await expect(main.getByText("Account 1330 (India book)", { exact: true }).locator("xpath=following-sibling::dd")).toHaveText("₹4,140.00");
  // Refusal: sourcing sees the page but no Write off button.
  await expect(main.getByRole("button", { name: /^Write off / })).toHaveCount(0);

  // 5. The founder cannot write off while JWC-000002 is out; closes it short; a blank reason is refused; then writes off, 40 kg back.
  await switchTo(page, "Sujith");
  const refused = await openWriteOff(page, "PRD-000005");
  await fillStable(refused.locator("#wo-reason"), "Style dropped");
  await refused.getByRole("button", { name: "Write off", exact: true }).click();
  await expect(refused.getByText(NOT_OUT)).toBeVisible();
  await refused.getByRole("button", { name: "Cancel" }).click();
  await expect(refused).toBeHidden();

  await page.goto(orderUrl);
  await receive(page, "JWC-000002", "0", "0", "Style dropped");

  const dialog = await openWriteOff(page, "PRD-000005");
  await dialog.getByRole("button", { name: "Write off", exact: true }).click();
  await expect(dialog.getByText("Say why the work in progress is written off.")).toBeVisible();
  await pick(page, dialog.getByRole("combobox", { name: "Back to" }), "Bhiwandi warehouse");
  await fillStable(dialog.getByLabel(/^Back to stock/), "40");
  await fillStable(dialog.locator("#wo-reason"), "Style dropped");
  await dialog.getByRole("button", { name: "Write off", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("PRD-000005 is written off. Post it from Money › Overview.")).toBeVisible();

  // The order's own card says so.
  await page.goto(orderUrl);
  await expect(main.getByRole("region", { name: "Work in progress" })).toContainText(/Written off by Sujith on \d{1,2} \w{3} \d{4}: Style dropped\./);

  // 6. Post new events: job work leaves 1330 to 5300, and the 60 kg written off leaves 1310 to 5300.
  await postNewEvents(page);
  const line = (lines: Locator, account: string) => lines.getByRole("row").filter({ has: page.getByRole("cell", { name: new RegExp(`^${account} `) }) });
  const cleared = await openJournal(page, "WIP cleared PRD-000005 JB-000001");
  await expect(line(cleared, "5300").getByRole("cell").nth(1)).toHaveText("4140.00");
  await expect(line(cleared, "1330").getByRole("cell").nth(2)).toHaveText("4140.00");
  const written = await openJournal(page, "WIP write-off PRD-000005");
  await expect(line(written, "5300").getByRole("cell").nth(1)).toHaveText("86111.86");
  await expect(line(written, "1310").getByRole("cell").nth(2)).toHaveText("86111.86");
});
