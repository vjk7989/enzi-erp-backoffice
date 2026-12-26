import { type Page } from "@playwright/test";
import { currentStep, expect, pick, reload, signInAs, switchTo, test, viewUrl } from "./flow";
import { planFinal, recordPass, rowWith } from "./making";
import { fillStable } from "./money";

// Epic E34 (docs/bmad/epics/e34-buying-making-topup.md, E34.8), one run: the Shree jersey price gets a smallest order of 1,500 kg,
// so the suggested 1,340 kg rises to it; the sent order's due date moves with a reason; 260 kg arrives in two rolls (160 + 100) and
// is issued to the job worker for PRD-000005; the finish date moves; 900 tees come in and the order is closed with waste per roll;
// the leftover (6 + 4 kg) comes back to Bhiwandi and the rolls show it.
//
// Hand figures: tech pack 0.28 kg a tee × 900 = 252 kg planned. Roll 1: 160 = 150 used + 4 wasted + 6 left. Roll 2: 100 = 93 + 3 + 4.
// Used 243, wasted 7, consumed 250 (−0.8% on plan). Per tee 243 ÷ 900 = 0.270 kg. Waste 7 ÷ 250 = 2.8%.

const JERSEY = "Single jersey 180 gsm · Ember";
const WHY_RAISED = "Raised from 1,340 to the supplier's smallest order of 1,500 kg.";

test("smallest order → dated change with a reason → two rolls to the factory → new finish date → close by roll → leftover back", async ({ page }) => {
  test.setTimeout(480_000);
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");
  // The app's today (the browser clock only).
  await page.clock.install({ time: new Date("2026-12-15T10:00:00+05:30") });

  // 1. Sourcing enters Shree's smallest order for Ember jersey; the suggestion rises to it, at the 1,000 kg price step.
  await signInAs(page, "Aditi Rao");
  await page.goto("/buying/price-lists/edit?id=pl-shree-jer-ember");
  await fillStable(main.getByLabel("Smallest order"), "1500");
  await main.getByRole("button", { name: "Save rate" }).click();
  await expect(page).toHaveURL(/\/buying\/price-lists\/view\/?\?id=pl-shree-jer-ember/);

  await page.goto("/buying/suggested-buys");
  await expect(main.getByRole("heading", { level: 1, name: "Suggested buys" })).toBeVisible();
  const suggestion = main.getByRole("row").filter({ hasText: "FAB-JER-EMB" });
  await expect(main.getByLabel("Buy quantity for FAB-JER-EMB")).toHaveValue("1500");
  await expect(suggestion).toContainText(WHY_RAISED);
  await expect(suggestion.getByRole("cell", { name: "298", exact: true })).toBeVisible();
  await main.getByRole("checkbox", { name: "Select FAB-JER-EMB for Bhiwandi warehouse" }).check();
  await main.getByRole("button", { name: "Create POs" }).click();
  await main.getByRole("status").filter({ hasText: "Draft purchase orders:" }).getByRole("link", { name: /Shree Textiles Surat/ }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\/?\?id=/);
  const poUrl = page.url();

  // 2. 1,500 × ₹298 is over ₹2 lakh, so the founder approves it and it is sent.
  await main.getByRole("button", { name: "Send to Shree Textiles Surat" }).click();
  await expect(main.getByText("Waiting for approval", { exact: true })).toBeVisible();
  await switchTo(page, "Sujith");
  await main.getByLabel("Approval", { exact: true }).getByRole("button", { name: "Approve", exact: true }).click();
  await expect(currentStep(page)).toHaveText("Sent");

  // 3. The due date moves from 14 to 21 Jan: refused without a reason, then recorded in the order's changes.
  await switchTo(page, "Aditi Rao");
  await main.getByRole("link", { name: "Change this order" }).click();
  const due = main.getByLabel("Due date, line 1");
  await expect(due).toHaveValue("2027-01-14");
  await fillStable(due, "2027-01-21");
  await main.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/edit/);
  await pick(page, main.getByRole("combobox", { name: "Why is it changing?" }), "Supplier asked");
  await main.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\/?\?id=/);
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(main.getByLabel("Amendments")).toContainText("Revision 1 · Line 1 due date 2027-01-14 → 2027-01-21 · Supplier asked · Aditi Rao");

  // 4. 260 kg of the order arrives in two rolls; quality passes both.
  await main.getByRole("button", { name: "Mark confirmed" }).click();
  await expect(currentStep(page)).toHaveText("Confirmed");
  await switchTo(page, "Rajesh Patil");
  await page.goto(`/buying/receipts/new?po=${new URL(poUrl).searchParams.get("id")}`);
  await fillStable(main.getByLabel("Quantity received, line 1"), "260");
  await fillStable(main.getByLabel("Shipped per dispatch note, line 1"), "260");
  for (const [i, qty] of ["160", "100"].entries()) {
    await main.getByRole("button", { name: "Add a roll, line 1" }).click();
    await main.getByLabel(`Roll ${i + 1} quantity, line 1`).fill(qty);
    await main.getByLabel(`Roll ${i + 1} dye lot, line 1`).fill("DL-340");
  }
  await main.getByRole("button", { name: "Post this receipt" }).click();
  await expect(page).toHaveURL(/\/buying\/receipts\/view\/?\?id=/);
  const grn = (await main.getByText(/^GRN-\d{6}$/).first().textContent())!.trim();
  const [r1, r2] = [`${grn}-01`, `${grn}-02`];

  await switchTo(page, "Meera Iyer");
  await page.goto("/stock/rolls");
  await main.getByRole("checkbox", { name: `Select roll ${r1}` }).check();
  await main.getByRole("checkbox", { name: `Select roll ${r2}` }).check();
  await main.getByRole("button", { name: "Pass 2 rolls" }).click();
  await expect(rollRow(page, r2)).toContainText("Ready");

  // 5. Sourcing plans production on PO-IN-000222; the warehouse issues both rolls to it.
  await switchTo(page, "Aditi Rao");
  await page.goto("/making/production-orders/new");
  await pick(page, "Job-work order line", /^PO-IN-000222 · /);
  for (const s of ["XS", "XXL"]) await main.getByLabel(`${s} parts`, { exact: true }).fill("0");
  for (const [s, p] of Object.entries({ S: "1", M: "2", L: "2", XL: "1" })) await main.getByLabel(`${s} parts`, { exact: true }).fill(p);
  await expect(main.locator('p[aria-live="polite"]').filter({ hasText: /^Total/ })).toHaveText("Total 1200 of 1200");
  await main.getByRole("button", { name: "Plan production", exact: true }).click();
  await expect(page).toHaveURL(/\/making\/production-orders\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1, name: "PRD-000005" })).toBeVisible();
  const prdUrl = page.url();

  await switchTo(page, "Rajesh Patil");
  await page.goto(viewUrl("purchase-orders", "po-in-000222"));
  const components = main.getByLabel("Materials supplied by ENZI", { exact: true });
  await components.getByRole("button", { name: "Issue materials" }).click();
  await dialog.getByLabel("From", { exact: true }).selectOption({ label: "Bhiwandi warehouse" });
  await dialog.getByLabel(`Issue roll ${r1}`).check();
  await dialog.getByLabel(`Issue roll ${r2}`).check();
  await expect(dialog.getByLabel(`Quantity from roll ${r1}`)).toHaveValue("160");
  await expect(dialog.getByLabel(`Quantity from roll ${r2}`)).toHaveValue("100");
  await dialog.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(dialog).toBeHidden();
  for (const r of [r1, r2]) await expect(components.getByRole("listitem").filter({ hasText: `roll ${r}` })).toBeVisible();

  // 6. Sourcing reports cutting and moves the finish date to 20 Jan.
  await switchTo(page, "Aditi Rao");
  await page.goto(prdUrl);
  const report = page.getByRole("dialog", { name: "Report progress" });
  await expect(async () => {
    if (!(await report.isVisible())) await main.getByRole("button", { name: "Report progress" }).click();
    await expect(report).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await pick(page, report.getByRole("combobox", { name: "Stage" }), "Cut");
  await report.getByLabel("In", { exact: true }).fill("910");
  await report.getByLabel("Good", { exact: true }).fill("900");
  await report.getByLabel("Rejected", { exact: true }).fill("10");
  await report.getByRole("button", { name: "Save report" }).click();
  await expect(report).toBeHidden();

  await main.getByRole("button", { name: "New finish date" }).click();
  const finish = page.getByRole("dialog", { name: "New finish date" });
  await finish.getByLabel("New finish date").fill("2027-01-20");
  await pick(page, finish.getByRole("combobox", { name: "Reason" }), "Material delay");
  await finish.getByRole("button", { name: "Save date" }).click();
  await expect(finish).toBeHidden();
  const exFactory = rowWith(page, main.getByRole("table", { name: "Stages" }), "Ex-factory");
  await expect(exFactory).toContainText("5 Jan, now 20 Jan: Material delay");
  await reload(page);
  await expect(exFactory).toContainText("5 Jan, now 20 Jan: Material delay");

  // 7. The final inspection passes and 900 tees are received, so the order can be closed.
  await switchTo(page, "Meera Iyer");
  await planFinal(page, new URL(prdUrl).searchParams.get("id")!);
  await recordPass(page);
  await switchTo(page, "Rajesh Patil");
  await page.goto("/buying/receipts/new?po=po-in-000222");
  await fillStable(main.getByLabel("Quantity received, line 1"), "900");
  await fillStable(main.getByLabel("Shipped per dispatch note, line 1"), "900");
  for (const [size, n] of Object.entries({ S: "150", M: "300", L: "300", XL: "150" })) await main.getByLabel(`Size ${size}, line 1`).fill(n);
  await main.getByRole("button", { name: "Post this receipt" }).click();
  await expect(page).toHaveURL(/\/buying\/receipts\/view\/?\?id=/);

  // 8. Close roll by roll, with waste.
  await switchTo(page, "Aditi Rao");
  await page.goto(prdUrl);
  const closeOut = main.getByRole("region", { name: "Close-out" });
  await expect(closeOut).toContainText("Received good: 900 · passed final inspection: 1200");
  const box = (header: "Used" | "Wasted", roll: string) => closeOut.getByRole("textbox", { name: `${header} ${JERSEY}, roll ${roll}` });
  // Filled in from the 252 kg plan: roll 1 first, then 92 kg of roll 2.
  await expect(box("Used", r1)).toHaveValue("160");
  await expect(box("Used", r2)).toHaveValue("92");
  for (const [roll, used, wasted] of [[r1, "150", "4"], [r2, "93", "3"]] as const) {
    await box("Used", roll).fill(used);
    await box("Wasted", roll).fill(wasted);
  }
  const consumption = closeOut.getByRole("table", { name: "Consumption against plan" });
  const first = consumption.getByRole("row").filter({ hasText: r1 });
  await expect(first.getByRole("cell", { name: "252 kg", exact: true })).toBeVisible();
  await expect(first.getByRole("cell", { name: "260 kg", exact: true })).toBeVisible();
  await expect(first.getByRole("cell", { name: "6 kg", exact: true })).toBeVisible();
  await expect(first.getByRole("cell", { name: "-0.8%", exact: true })).toBeVisible();
  await expect(consumption.getByRole("row").filter({ hasText: r2 }).getByRole("cell", { name: "4 kg", exact: true })).toBeVisible();
  const perPiece = closeOut.getByRole("listitem").filter({ hasText: JERSEY });
  await expect(perPiece).toHaveText(`${JERSEY}: 0.270 kg per piece, tech pack 0.280 · waste 2.8%`);
  await closeOut.getByRole("button", { name: "Close out" }).click();
  await expect(closeOut.getByText(/^Closed by Aditi Rao on /)).toBeVisible();
  const saved = closeOut.getByRole("table", { name: "Saved close-out" });
  for (const [roll, used, wasted] of [[r1, "150 kg", "4 kg"], [r2, "93 kg", "3 kg"]] as const) {
    const row = saved.getByRole("row").filter({ hasText: roll });
    await expect(row.getByRole("cell", { name: used, exact: true })).toBeVisible();
    await expect(row.getByRole("cell", { name: wasted, exact: true })).toBeVisible();
  }
  // The saved close-out shows what was stored: no tech pack figure.
  await expect(perPiece).toHaveText(`${JERSEY}: 0.270 kg per piece · waste 2.8%`);

  // 9. Both rolls read "Used up" until their leftover is brought back to Bhiwandi.
  await page.goto("/stock/rolls");
  await main.getByRole("radio", { name: "All" }).click();
  for (const r of [r1, r2]) await expect(rollRow(page, r)).toContainText("Used up");

  await page.goto("/making/leftovers");
  await expect(main.getByRole("heading", { level: 1, name: "Leftover at factories" })).toBeVisible();
  const leftovers = main.getByRole("table", { name: "Leftover at factories" });
  for (const [roll, qty] of [[r1, "6"], [r2, "4"]] as const) {
    const row = leftovers.getByRole("row").filter({ hasText: roll });
    await expect(row).toContainText("Kavya Apparels Tiruppur");
    await row.getByRole("button", { name: `Bring back ${JERSEY} roll ${roll} from Kavya Apparels Tiruppur` }).click();
    await expect(dialog.getByLabel("Quantity (kg)")).toHaveValue(qty);
    await pick(page, dialog.getByRole("combobox", { name: "Back to" }), "Bhiwandi warehouse");
    await dialog.getByRole("button", { name: "Bring back" }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toHaveCount(0);
  }

  await page.goto("/stock/rolls");
  await main.getByRole("radio", { name: "All" }).click();
  for (const [roll, left] of [[r1, "6 kg"], [r2, "4 kg"]] as const) {
    await expect(rollRow(page, roll).getByRole("cell", { name: left, exact: true })).toBeVisible();
    await expect(rollRow(page, roll)).toContainText("Ready");
    await expect(rollRow(page, roll)).toContainText("Bhiwandi warehouse");
  }
});

const rollRow = (page: Page, roll: string) => page.getByRole("main").getByRole("row").filter({ hasText: roll });
