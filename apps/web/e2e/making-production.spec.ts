import { type Locator, type Page } from "@playwright/test";
import { expect, pick, reload, signInAs, test, viewUrl } from "./flow";
import { makingUrl, pickIn, rowWith } from "./making";

// Plan Phase 5 S5.19 (ADR-045..050): plan production on a job-work line (S5.6, S5.11), issue materials through the ledger
// (S5.4, S5.10), stage reports, a late reason and "Notify sourcing lead" into the demo outbox (S5.12), and close-out (S5.15).
// Seed: PO-IN-000222 (Kavya, 1,200 Pace Tees, sent) has no production order; PRD-000001 on PO-IN-000224 has cut done
// (492 good) and stitch due 12 Dec 2026 and not done, so it is late from 13 Dec 2026 on; PRD-000003 on PO-IN-000225 has all
// stages done, 300 received and a passed final (600).

const PRD1 = makingUrl("production-orders", "prd-000001");
const PRD3 = makingUrl("production-orders", "prd-000003");

/** Number in a quantity cell ("1,234.5 kg" → 1234.5). */
const qtyOf = async (cell: Locator) => Number(((await cell.textContent()) ?? "").replace(/[^\d.\-−]/g, "").replace("−", "-"));

/** The demo rows of a local store, read straight from the browser (only the outbox and ledger, which no screen lists for these records). */
async function storeRows(page: Page, suffix: string): Promise<Record<string, unknown>[]> {
  return page.evaluate((s) => {
    const key = Object.keys(window.localStorage).find((k) => k.startsWith("enzi:") && k.endsWith(`:${s}`));
    return key ? (JSON.parse(window.localStorage.getItem(key) ?? "[]") as Record<string, unknown>[]) : [];
  }, suffix);
}

test("sourcing plans production on PO-IN-000222 with sizes 1:2:2:1 and mixed fabric; the order shows on /making and the line cannot be planned twice", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/making/production-orders/new");
  await expect(main.getByRole("heading", { level: 1, name: "Plan production" })).toBeVisible();
  await pick(page, "Job-work order line", /^PO-IN-000222 · /);

  // The approved v1 is pinned and its PP sample is approved.
  await expect(main.getByRole("link", { name: "TP-000001 v1, approved" })).toBeVisible();
  await expect(main.getByText("Approved", { exact: true })).toBeVisible();
  await pick(page, "Who supplies the fabric", "Mixed");

  // Sizes: nothing for XS and XXL, then S 1 : M 2 : L 2 : XL 1 of 1,200.
  const total = main.locator('p[aria-live="polite"]').filter({ hasText: /^Total/ });
  for (const s of ["XS", "S", "M", "L", "XL", "XXL"]) await main.getByLabel(`${s} parts`, { exact: true }).fill("0");
  await expect(main.getByText("Give at least one size some parts.")).toBeVisible();
  for (const [s, p] of Object.entries({ S: "1", M: "2", L: "2", XL: "1" })) await main.getByLabel(`${s} parts`, { exact: true }).fill(p);
  await expect(total).toHaveText("Total 1200 of 1200");
  await expect(main.getByText("Give at least one size some parts.")).toHaveCount(0);

  // Dates out of order are named; putting cut back on the stitch day clears it.
  const stitch = await main.getByLabel("Stitch", { exact: true }).inputValue();
  await main.getByLabel("Cut", { exact: true }).fill("2027-01-05");
  await expect(main.getByText("Cut cannot be after stitch.")).toBeVisible();
  await main.getByLabel("Cut", { exact: true }).fill(stitch);
  await expect(main.getByText("Cut cannot be after stitch.")).toHaveCount(0);

  await main.getByRole("button", { name: "Plan production", exact: true }).click();
  await expect(page).toHaveURL(/\/making\/production-orders\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("PRD-000005");
  const fact = (label: string) => main.locator('[data-slot="fact-cell"]').filter({ has: page.getByText(label, { exact: true }) }).locator("dd").first();
  await expect(fact("Size ratio")).toContainText("S 200 · M 400 · L 400 · XL 200");
  await expect(fact("Fabric by")).toHaveText("Mixed");
  await expect(fact("Purchase order")).toHaveText("PO-IN-000222");
  await expect(fact("Tech pack")).toHaveText("TP-000001 v1");

  await page.goto("/making");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/^5 production orders, \d+ late$/);
  const row = main.getByRole("table", { name: "Production orders" }).getByRole("row").filter({ hasText: "PRD-000005" });
  await expect(row).toContainText("PO-IN-000222");
  await expect(row).toContainText("Kavya Apparels Tiruppur");
  await expect(row).toContainText("Planned");

  // Every job-work line now has an order, so nothing is left to plan.
  await page.goto("/making/production-orders/new");
  await expect(main.getByText("No job-work line is waiting to be planned.")).toBeVisible();
});

test("the designer cannot plan production: no button on /making and the form is view-only", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Kabir Menon");
  await page.goto("/making");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/^4 production orders, \d+ late$/);
  await expect(main.getByRole("link", { name: "Plan production" })).toHaveCount(0);
  await page.goto("/making/production-orders/new");
  await expect(main.getByText("Only sourcing or the founder can plan production.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Plan production" })).toHaveCount(0);
});

test("issuing jersey from Bhiwandi on PO-IN-000224 moves it to Kavya: the From list skips the factory, and stock at the factory goes up", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  const materials = main.getByRole("table", { name: "Materials supplied by ENZI" });
  const jersey = rowWith(page, materials, "Single jersey 180 gsm · Ember");

  await page.goto(PRD1);
  await expect(main.getByRole("heading", { level: 1, name: "PRD-000001" })).toBeVisible();
  await expect(jersey.getByRole("cell").nth(2)).toHaveText("60 kg");
  const before = await qtyOf(jersey.getByRole("cell").nth(4));
  expect(before).toBeGreaterThanOrEqual(60);

  await page.goto(viewUrl("purchase-orders", "po-in-000224"));
  const card = main.getByLabel("Materials supplied by ENZI", { exact: true });
  await card.getByRole("button", { name: "Issue materials" }).click();
  const dialog = page.getByRole("dialog", { name: "Issue materials" });
  const from = dialog.getByLabel("From");
  await expect(from.locator("option", { hasText: "Bhiwandi warehouse" })).toHaveCount(1);
  await expect(from.locator("option", { hasText: "Kavya Apparels Tiruppur" })).toHaveCount(0);
  await from.selectOption({ label: "Bhiwandi warehouse" });
  await dialog.getByLabel(/^Single jersey 180 gsm in Ember \(to issue /).fill("20");
  await dialog.getByLabel("Note", { exact: true }).fill("E2E second lot");
  await dialog.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByRole("listitem").filter({ hasText: "E2E second lot" })).toContainText("Single jersey 180 gsm in Ember 20 kg");

  await page.goto(PRD1);
  await expect(jersey.getByRole("cell").nth(2)).toHaveText("80 kg");
  await expect.poll(() => qtyOf(jersey.getByRole("cell").nth(4))).toBe(before + 20);
});

test("a stage report over what the previous stage made is refused; a good one updates the stage table and survives a reload", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto(PRD1);
  const stages = main.getByRole("table", { name: "Stages" });
  const stitch = rowWith(page, stages, "Stitch");
  await expect(stitch.getByRole("cell").nth(2)).toHaveText("300");

  await main.getByRole("button", { name: "Report progress" }).click();
  const dialog = page.getByRole("dialog", { name: "Report progress" });
  await expect(dialog.getByRole("combobox", { name: "Stage" })).toHaveText("Stitch");
  const fill = async (i: string, g: string, r: string) => {
    await dialog.getByLabel("In", { exact: true }).fill(i);
    await dialog.getByLabel("Good", { exact: true }).fill(g);
    await dialog.getByLabel("Rejected", { exact: true }).fill(r);
    await dialog.getByRole("button", { name: "Save report" }).click();
  };
  // Good + rejected over what went in.
  await fill("10", "10", "5");
  await expect(dialog.getByRole("alert")).toHaveText("Good plus rejected cannot be more than what went in.");
  // 300 already in + 200 = 500, more than the 492 good from cut.
  await fill("200", "190", "10");
  await expect(dialog.getByRole("alert")).toHaveText("Only 492 good pieces came out of cut, so stitch cannot take in 500.");
  // Exactly up to the limit is fine: 300 + 150.
  await fill("150", "140", "10");
  await expect(dialog).toBeHidden();
  await expect(stitch.getByRole("cell").nth(2)).toHaveText("450");
  await expect(stitch.getByRole("cell").nth(3)).toHaveText("390");
  await expect(stitch.getByRole("cell").nth(4)).toHaveText("20");
  await reload(page);
  await expect(stitch.getByRole("cell").nth(2)).toHaveText("450");
});

test("a late reason on the late stitch stage needs a reason (and a note for Other); Notify sourcing lead writes one outbox row a day", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto(PRD1);
  const stages = main.getByRole("table", { name: "Stages" });
  const stitch = rowWith(page, stages, "Stitch");
  await expect(stitch).toContainText(/Late \d+ days?/);
  // Cut is done and on time: no late button there.
  await expect(rowWith(page, stages, "Cut").getByRole("button")).toHaveCount(0);

  await main.getByRole("button", { name: "Record late reason for Stitch" }).click();
  const dialog = page.getByRole("dialog", { name: "Record late reason: Stitch" });
  await dialog.getByRole("button", { name: "Save reason" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Pick the reason first.");
  await pickIn(page, dialog, "Reason", "Other");
  await dialog.getByRole("button", { name: "Save reason" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Say what the reason is when you choose Other.");
  await pickIn(page, dialog, "Reason", "Material delay");
  await dialog.getByLabel("Note", { exact: true }).fill("Yarn late at the dyer");
  await dialog.getByRole("button", { name: "Save reason" }).click();
  await expect(dialog).toBeHidden();
  await expect(stitch).toContainText("Material delay (Yarn late at the dyer)");
  await expect(stitch.getByRole("button", { name: "Record late reason for Stitch" })).toHaveText("Change reason");

  // Notify: one email row to the PO owner; a second press the same day writes nothing.
  await main.getByRole("button", { name: "Notify sourcing lead (demo)" }).click();
  await expect(page.getByText("Saved a message to Aditi Rao in the outbox. Nothing was really sent (demo).")).toBeVisible();
  await main.getByRole("button", { name: "Notify sourcing lead (demo)" }).click();
  await expect(page.getByText("Aditi Rao was already told today.")).toBeVisible();
  const rows = (await storeRows(page, "outbox")).filter((r) => r.refType === "production-orders" && r.refId === "prd-000001");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ channel: "email", subject: "PRD-000001 is running late", to: { name: "Aditi Rao", email: "aditi@enzi.example" } });
  expect(String(rows[0]!.text)).toMatch(/Stitch: \d+ days? late \(Material delay\)/);

  // The sourcing lead's Needs attention item carries the reason.
  await page.goto("/needs-attention");
  const item = main.getByRole("link").filter({ hasText: /PRD-000001 is running late: .*stitch/ });
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Stitch: Material delay (Yarn late at the dyer)");
});

test("closing out PRD-000003 refuses more than the factory holds, then writes consumption once and closes the order", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto(PRD3);
  await expect(main.getByRole("heading", { level: 1, name: "PRD-000003" })).toBeVisible();
  const closeOut = main.getByRole("region", { name: "Close-out" });
  await expect(closeOut).toContainText("Received good: 300 · passed final inspection: 600");
  const terry = rowWith(page, main.getByRole("table", { name: "Materials supplied by ENZI" }), "French terry 280 gsm · Charcoal");
  const before = await qtyOf(terry.getByRole("cell").nth(4));
  expect(before).toBeGreaterThan(150);

  const consumed = closeOut.getByRole("textbox", { name: "Used French terry 280 gsm · Charcoal" });
  await consumed.fill("99999");
  await closeOut.getByRole("button", { name: "Close out" }).click();
  await expect(closeOut.getByRole("alert")).toHaveText(/^French terry 280 gsm: 99999 consumed is more than the [\d.]+ at the factory\.$/);
  expect((await storeRows(page, "stock-movements")).filter((m) => m.kind === "consumption" && m.refId === "prd-000003")).toHaveLength(0);

  await consumed.fill("150");
  await closeOut.getByRole("button", { name: "Close out" }).click();
  await expect(closeOut.getByText(/^Closed by Aditi Rao on /)).toBeVisible();
  await expect(rowWith(page, closeOut.getByRole("table", { name: "Saved close-out" }), "French terry 280 gsm · Charcoal")).toContainText("150 kg");
  await expect(main.getByRole("button", { name: "Report progress" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Close out" })).toHaveCount(0);
  await expect.poll(() => qtyOf(terry.getByRole("cell").nth(4))).toBe(before - 150);

  const moves = (await storeRows(page, "stock-movements")).filter((m) => m.kind === "consumption" && m.refId === "prd-000003");
  expect(moves.find((m) => m.skuId === "mat-try-charcoal")).toMatchObject({ qty: -150, locationId: "loc-kavya", state: "ready" });
  await reload(page);
  await expect(closeOut.getByText(/^Closed by Aditi Rao on /)).toBeVisible();
  expect((await storeRows(page, "stock-movements")).filter((m) => m.kind === "consumption" && m.refId === "prd-000003")).toHaveLength(moves.length);
  await page.goto("/making");
  await expect(main.getByRole("table", { name: "Production orders" }).getByRole("row").filter({ hasText: "PRD-000003" })).toContainText("Closed");
});

test("close-out of PRD-000001 is refused while no final inspection has passed, and nothing is written", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto(PRD1);
  const closeOut = main.getByRole("region", { name: "Close-out" });
  await expect(closeOut).toContainText("passed final inspection: 0");
  await closeOut.getByRole("button", { name: "Close out" }).click();
  await expect(closeOut.getByRole("alert")).toHaveText("No garments have passed final inspection yet, so the order cannot be closed.");
  await expect(main.getByRole("button", { name: "Report progress" })).toBeVisible();
  expect((await storeRows(page, "stock-movements")).filter((m) => m.kind === "consumption" && m.refId === "prd-000001")).toHaveLength(0);
});
