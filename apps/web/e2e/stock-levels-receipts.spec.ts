import { type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { expect, pick, reload, signInAs, switchTo, test } from "./flow";

// Plan Phase 2 S2.3.1 (levels, replenishment), S2.3.2 (garment receipts → ledger, QC release, customs owner change, carrier claim),
// S2.3.3 (reports, Today) and S2.4.1. ADR-032 addendum 5.

const main = (page: Page) => page.getByRole("main");

/** The SKU page's "Why N and not M" cells of one place: Ready, Reserved, Held, Awaiting, Rejected, Rework, On the way, Buffer, Sellable. */
const placeCells = (page: Page, place: string) =>
  main(page)
    .getByRole("table", { name: "Pieces per place and state" })
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: place, exact: true }) })
    .getByRole("cell");

async function openTab(tab: Locator) {
  await expect(async () => {
    if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass();
}

/** Pieces per owner in the overview's Accounting view ("By owner" table). */
async function piecesByOwner(page: Page): Promise<Record<string, number>> {
  await page.goto("/stock");
  await openTab(main(page).getByRole("tab", { name: "Accounting view" }));
  const table = main(page).getByRole("table", { name: "By owner" });
  await expect(table.getByRole("row").nth(1)).toBeVisible();
  const out: Record<string, number> = {};
  for (const row of await table.getByRole("row").all()) {
    const cells = await row.getByRole("cell").allTextContents();
    if (cells.length === 3) out[cells[0]] = Number(cells[1].replace(/,/g, ""));
  }
  return out;
}

test("replenishment: suggestions for two stores become two requested transfers", async ({ page }) => {
  const m = main(page);
  await signInAs(page, "Aditi Rao");
  await page.goto("/stock/replenishment");
  await expect(m.getByRole("heading", { level: 1, name: "Replenishment" })).toBeVisible();
  const create = m.getByRole("button", { name: "Create transfers" });
  await expect(create).toBeDisabled();

  // The warehouse has no Ember XXL: nothing to tick, and a similar item is hinted.
  const noStock = m.getByRole("checkbox", { name: "Select Pace Tee · Ember · XXL for Mumbai Bandra store" });
  await expect(noStock).toBeDisabled();
  await expect(m.getByRole("row").filter({ has: page.getByRole("checkbox", { name: "Select Pace Tee · Ember · XXL for Mumbai Bandra store" }) })).toContainText("Try instead: Pace Tee · Bone · XXL (4 ready at Bhiwandi warehouse).");

  const delhi = m.getByRole("checkbox", { name: "Select Pace Tee · Ember · L for Delhi Khan Market store" });
  const bandra = m.getByRole("checkbox", { name: "Select Shift Hoodie · Ember · XXL for Mumbai Bandra store" });
  const delhiQty = m.getByRole("spinbutton", { name: "Quantity for Pace Tee · Ember · L at Delhi Khan Market store" });
  const bandraQty = m.getByRole("spinbutton", { name: "Quantity for Shift Hoodie · Ember · XXL at Mumbai Bandra store" });
  // Delhi needs 7 and the warehouse can cover it; Bandra's suggestion is capped by what the warehouse can send
  // (ready minus pieces reserved for web orders), so the cap is read from the input.
  await expect(delhiQty).toHaveValue("7");
  const cap = Number(await bandraQty.getAttribute("max"));
  expect(cap).toBeGreaterThanOrEqual(1);
  expect(cap).toBeLessThan(4); // below the 4 needed: the warehouse cannot cover Bandra
  await expect(bandraQty).toHaveValue(String(cap));
  await expect(m.getByRole("row").filter({ has: page.getByRole("spinbutton", { name: "Quantity for Shift Hoodie · Ember · XXL at Mumbai Bandra store" }) }).getByRole("cell").nth(4)).toHaveText(String(cap)); // Warehouse has
  await delhi.check();
  await bandra.check();

  // One over the cap, and zero, are refused.
  const refused = m.getByText(`Shift Hoodie · Ember · XXL for Mumbai Bandra store: send between 1 and ${cap} pieces.`);
  await bandraQty.fill(String(cap + 1));
  await create.click();
  await expect(refused).toBeVisible();
  await bandraQty.fill("0");
  await create.click();
  await expect(refused).toBeVisible();
  await bandraQty.fill(String(cap));
  await create.click();

  const made = m.getByRole("status").filter({ hasText: "Requested:" }).getByRole("link");
  await expect(made).toHaveCount(2);
  // The seed sets where the series starts, so read the numbers back: two new TR- numbers above every seeded one, in order.
  const seeded = ["stock/transfers.json", "warehouse/transfers-requested.json"].flatMap(
    (f) => JSON.parse(readFileSync(new URL(`../src/data/seed/${f}`, import.meta.url), "utf8")) as { number: string }[],
  );
  const highest = Math.max(...seeded.map((t) => Number(t.number.slice(3))));
  const numbers = await made.allTextContents();
  for (const n of numbers) expect(n).toMatch(/^TR-\d{6}$/);
  expect(numbers.map((n) => Number(n.slice(3)))).toEqual([highest + 1, highest + 2]);
  await expect(create).toBeDisabled(); // the ticks are cleared

  // One requested transfer per store, numbered in store order.
  const wanted: Record<string, [string, string]> = {
    "Delhi Khan Market store": ["Pace Tee · Ember · L", "7"],
    "Mumbai Bandra store": ["Shift Hoodie · Ember · XXL", String(cap)],
  };
  const seen: string[] = [];
  for (const number of numbers) {
    await page.goto("/stock/transfers");
    await m.getByRole("link", { name: number }).click();
    await expect(m.getByRole("heading", { level: 1, name: number })).toBeVisible();
    const sub = (await m.getByText(/^Bhiwandi warehouse to /).textContent())!.replace("Bhiwandi warehouse to ", "").trim();
    expect(Object.keys(wanted)).toContain(sub);
    seen.push(sub);
    await expect(m.getByText("Requested", { exact: true }).first()).toBeVisible();
    const [sku, qty] = wanted[sub];
    await expect(m.getByRole("table").first().getByRole("row")).toHaveCount(2); // header + one line
    await expect(m.getByRole("row").filter({ hasText: sku }).getByRole("cell").nth(1)).toHaveText(qty);
  }
  expect(seen.sort()).toEqual(Object.keys(wanted).sort());
});

test("stock levels: Aditi edits a min/max (bad values refused); Priya sees it read-only", async ({ page }) => {
  const m = main(page);
  const minLabel = "Minimum for Pace Tee · Ember · XS at Mumbai Bandra store";
  const maxLabel = "Maximum for Pace Tee · Ember · XS at Mumbai Bandra store";
  const row = m.getByRole("row").filter({ has: page.getByRole("spinbutton", { name: minLabel }) });

  await signInAs(page, "Aditi Rao");
  await page.goto("/stock/levels");
  await expect(m.getByRole("heading", { level: 1, name: "Stock levels" })).toBeVisible();
  const below = Number((await m.getByText(/^\d+ of \d+ store levels are below their minimum\.$/).textContent())!.match(/^\d+/)![0]);
  await expect(row.getByRole("cell").nth(2)).toHaveText("3"); // ready at Bandra
  await expect(row).not.toContainText("Below min");

  // Max below min is refused and nothing is saved.
  await m.getByRole("spinbutton", { name: minLabel }).fill("5");
  await m.getByRole("spinbutton", { name: maxLabel }).fill("4");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row.getByText("The maximum cannot be below the minimum.")).toBeVisible();
  // A blank minimum is refused.
  await m.getByRole("spinbutton", { name: minLabel }).fill("");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row.getByText("Enter a minimum and a maximum.")).toBeVisible();

  // Min 4 > 3 ready: the row turns "Below min" and the count goes up by one.
  await m.getByRole("spinbutton", { name: minLabel }).fill("4");
  await m.getByRole("spinbutton", { name: maxLabel }).fill("10");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(row).toContainText("Below min");
  await expect(m.getByText(new RegExp(`^${below + 1} of \\d+ store levels are below their minimum\\.$`))).toBeVisible();
  await reload(page);
  await expect(m.getByRole("spinbutton", { name: minLabel })).toHaveValue("4");
  await expect(m.getByRole("spinbutton", { name: maxLabel })).toHaveValue("10");

  await switchTo(page, "Priya Nair");
  await expect(m.getByText(/You can view the levels but not change them\.$/)).toBeVisible();
  await expect(m.getByRole("spinbutton")).toHaveCount(0);
  await expect(m.getByRole("button", { name: "Save" })).toHaveCount(0);
  const readOnly = m.getByRole("row").filter({ has: page.getByRole("cell", { name: "Pace Tee · Ember · XS", exact: true }) }).filter({ hasText: "Mumbai Bandra store" });
  await expect(readOnly.getByRole("cell")).toHaveText(["Mumbai Bandra store", "Pace Tee · Ember · XS", "3", "4", "10", "Below min"]);
});

test("a garment delivery on a work order is split by size; Meera passes some, holds one size; ready goes up and the receipt line is mixed", async ({ page }) => {
  const m = main(page);
  const skuM = "/stock/sku/view?id=sku-flex-jogger-charcoal-m";

  await signInAs(page, "Rajesh Patil");
  await page.goto(skuM);
  const readyBefore = Number(await placeCells(page, "Bhiwandi warehouse").first().textContent());

  // Warehouse records 100 Drift Joggers (Flex Jogger · Charcoal) on the in-production work order PO-IN-000223.
  await page.goto("/buying/receipts/new?po=po-in-000223");
  await page.getByLabel("Quantity received, line 1").fill("100");
  for (const [size, qty] of Object.entries({ S: "30", M: "40", L: "30" })) await page.getByLabel(`Size ${size}, line 1`, { exact: true }).fill(qty);
  await page.getByRole("button", { name: "Post this receipt" }).click();
  await expect(page).toHaveURL(/\/buying\/receipts\/view\/?\?id=/);
  const receiptUrl = page.url();
  const number = (await m.getByText(/^GRN-\d{6}$/).first().textContent())!.trim();
  await expect(m.getByRole("row").filter({ hasText: "Drift Jogger" })).toContainText("Awaiting inspection");

  // The warehouse sees the queue but cannot decide.
  await page.goto("/stock/inspection");
  const queue = m.locator('[data-slot="card"]').filter({ has: page.getByRole("link", { name: number, exact: true }) });
  await expect(queue.getByText("View only").first()).toBeVisible();
  await expect(queue.getByRole("button", { name: /^Pass / })).toHaveCount(0);

  await switchTo(page, "Meera Iyer");
  const row = (size: string, state = "Awaiting inspection") =>
    queue.getByRole("row").filter({ has: page.getByRole("rowheader", { name: `Flex Jogger · Charcoal · ${size}`, exact: true }) }).filter({ hasText: state });
  await expect(row("M").getByRole("cell").nth(3)).toHaveText("40");

  // More than waiting, or a part piece, cannot be released.
  const mQty = queue.getByRole("textbox", { name: "Pieces to release, Flex Jogger · Charcoal · M Awaiting inspection" });
  const passM = queue.getByRole("button", { name: "Pass Flex Jogger · Charcoal · M Awaiting inspection" });
  await mQty.fill("41");
  await expect(passM).toBeDisabled();
  await mQty.fill("2.5");
  await expect(passM).toBeDisabled();
  await mQty.fill("0");
  await expect(passM).toBeDisabled();
  // Pass 25 of the 40 M.
  await mQty.fill("25");
  await passM.click();
  await expect(row("M").getByRole("cell").nth(3)).toHaveText("15");
  // Hold all 30 L.
  await queue.getByRole("button", { name: "Hold Flex Jogger · Charcoal · L Awaiting inspection" }).click();
  const reason = page.getByRole("dialog");
  await pick(page, reason.getByRole("combobox", { name: "Defect type" }), "Uneven hem");
  await reason.getByRole("button", { name: "Save", exact: true }).click();
  await expect(reason).toBeHidden();
  await expect(row("L", "Held").getByRole("cell").nth(3)).toHaveText("30");
  await expect(row("L")).toHaveCount(0);
  // S untouched.
  await expect(row("S").getByRole("cell").nth(3)).toHaveText("30");

  // Ready at Bhiwandi went up by the 25 passed.
  await page.goto(skuM);
  await expect(placeCells(page, "Bhiwandi warehouse").first()).toHaveText(String(readyBefore + 25));

  // The receipt line shows the mixed state.
  await page.goto(receiptUrl);
  const line = m.getByRole("row").filter({ hasText: "Drift Jogger" });
  await expect(line).toContainText("45 awaiting inspection · 25 ready · 30 held");
  await reload(page);
  await expect(line).toContainText("45 awaiting inspection · 25 ready · 30 held");
});

test("GRN-000018: Farah sees the carrier-claim item on Today, marks it claimed, and the item is gone", async ({ page }) => {
  const m = main(page);
  const item = m.getByText(/^Receipt GRN-000018 short 2 \/ damaged 1: claim from the carrier$/);

  // The warehouse may not set a claim.
  await signInAs(page, "Rajesh Patil");
  await page.goto("/buying/receipts/view?id=rcp-000018");
  await expect(m.getByText("Carrier claim", { exact: true })).toBeVisible();
  await expect(m.getByRole("button", { name: /^Mark as / })).toHaveCount(0);

  await switchTo(page, "Farah Khan");
  await page.goto("/today");
  await expect(item).toBeVisible();
  await page.goto("/buying/receipts/view?id=rcp-000018");
  await expect(m.getByRole("button", { name: /^Mark as / })).toHaveText(["Mark as claimed"]);
  await m.getByRole("button", { name: "Mark as claimed" }).click();
  await expect(m.getByRole("button", { name: /^Mark as / })).toHaveText(["Mark as settled", "Mark as written off"]);
  await reload(page);
  await expect(m.getByRole("button", { name: /^Mark as / })).toHaveText(["Mark as settled", "Mark as written off"]);
  await expect(m.getByText("Carrier claim: claimed").first()).toBeVisible();

  await page.goto("/today");
  await expect(m.getByRole("heading", { level: 1 })).toHaveText(/, Farah$/);
  await expect(item).toHaveCount(0);
});

test("customs: Sujith moves Singapore-owned ready stock in India to ENZI India; the accounting view by owner follows", async ({ page }) => {
  const m = main(page);
  await signInAs(page, "Rajesh Patil");
  await page.goto("/stock/sku/view?id=sku-pace-tee-ember-m");
  await expect(m.getByRole("heading", { level: 2, name: /^Why / })).toBeVisible();
  // Not head office: no customs card.
  await expect(m.getByRole("heading", { name: "Ready stock owned by ENZI Singapore in India" })).toHaveCount(0);

  await switchTo(page, "Sujith");
  const before = await piecesByOwner(page);
  expect(before["ENZI Singapore"]).toBeGreaterThan(0);

  await page.goto("/stock/sku/view?id=sku-pace-tee-ember-m");
  await expect(m.getByRole("heading", { level: 2, name: "Ready stock owned by ENZI Singapore in India" })).toBeVisible();
  await expect(m.getByText("36 ready at Kavya Apparels Tiruppur")).toBeVisible();
  const qty = m.getByRole("textbox", { name: "Pieces to change owner, sku-pace-tee-ember-m ready" });
  const change = m.getByRole("button", { name: "Change owner at customs" });
  await expect(qty).toHaveValue("36");
  // Over what is there, zero, or part pieces: off.
  for (const bad of ["37", "0", "1.5", ""]) {
    await qty.fill(bad);
    await expect(change).toBeDisabled();
  }
  await qty.fill("10");
  await change.click();
  await expect(m.getByText("26 ready at Kavya Apparels Tiruppur")).toBeVisible();
  // The history has the paired owner change, and the factory still holds 36 ready (no movement of place).
  await expect(placeCells(page, "Kavya Apparels Tiruppur (not a selling place)").first()).toHaveText("36");
  const history = m.getByRole("table", { name: /movements, newest first$/ });
  await expect(history.getByRole("row").filter({ hasText: "Owner change" })).toHaveCount(2);
  await expect(history.getByRole("row").filter({ hasText: "Owner change" }).filter({ hasText: "-10" })).toContainText("ENZI Singapore");
  await expect(history.getByRole("row").filter({ hasText: "Owner change" }).filter({ hasText: "+10" })).toContainText("ENZI India");

  const after = await piecesByOwner(page);
  expect(after["ENZI Singapore"]).toBe(before["ENZI Singapore"] - 10);
  expect(after["ENZI India"]).toBe(before["ENZI India"] + 10);
  await expect(m.getByTestId("stock-total")).toBeVisible();
});

/** Opens the Stock-outs report and returns its CSV lines (the whole report; the table pages at 100 rows at most). */
async function stockOutLines(page: Page): Promise<string[]> {
  const m = main(page);
  await page.goto("/stock/reports");
  const chip = m.getByRole("radio", { name: "Stock-outs" });
  await expect(async () => {
    if ((await chip.getAttribute("aria-checked")) !== "true") await chip.click();
    await expect(chip).toBeChecked({ timeout: 1_000 });
  }).toPass();
  await expect(m.getByRole("heading", { level: 2, name: "Stock-outs" })).toBeVisible();
  const download = m.getByRole("button", { name: "Download as CSV" });
  await expect(download).toBeVisible();
  await expect(m.getByRole("table").locator("caption")).toHaveText(/^\d+ rows?$/);
  const total = Number((await m.getByRole("table").locator("caption").textContent())!.match(/^\d+/)![0]);
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(file.suggestedFilename()).toMatch(/^stock-stock-outs-\d{4}-\d{2}-\d{2}\.csv$/);
  const lines = readFileSync((await file.path())!, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "").slice(1);
  expect(lines).toHaveLength(total); // the CSV has every row, not just one page
  return lines;
}

test("stock-outs report adds a Hyderabad SKU once its last ready piece goes, and offers the CSV", async ({ page }) => {
  const m = main(page);
  const hyd = (lines: string[]) => lines.filter((l) => l.includes("Hyderabad Jubilee Hills store"));
  const isCharcoalXs = (l: string) => /PACE-TEE-CHARCOAL-XS/.test(l);
  await signInAs(page, "Aditi Rao");

  // Precondition: Hyderabad has exactly 1 ready Pace Tee Charcoal XS (after the seeded till sales), so it is not out yet.
  await page.goto("/stock/sku/view?id=sku-pace-tee-charcoal-xs");
  await expect(placeCells(page, "Hyderabad Jubilee Hills store").first()).toHaveText("1");
  const before = hyd(await stockOutLines(page));
  expect(before.length).toBeGreaterThan(0);
  expect(before.filter(isCharcoalXs)).toHaveLength(0);

  // Head office writes it off as damaged.
  await page.goto("/stock/adjustments/new");
  await pick(page, "SKU", "ENZ-SS27-PACE-TEE-CHARCOAL-XS");
  await pick(page, "Place", "Hyderabad Jubilee Hills store");
  await m.getByLabel("Pieces (+ or -)").fill("-1");
  await m.getByRole("button", { name: "Post adjustment" }).click();
  await expect(page).toHaveURL(/\/stock\/adjustments\/view\/?\?id=/);

  const after = hyd(await stockOutLines(page));
  expect(after).toHaveLength(before.length + 1);
  expect(after.filter(isCharcoalXs)).toHaveLength(1);

  // The warehouse owns the Hyderabad stock-outs on Today (no store manager there), now one more.
  await switchTo(page, "Rajesh Patil");
  await page.goto("/today");
  await expect(m.getByText(`${before.length + 1} SKUs out at Hyderabad Jubilee Hills store`, { exact: true })).toBeVisible();
});

test("stock-outs on the seed: the Hyderabad SKUs that are out are listed", async ({ page }) => {
  await signInAs(page, "Sujith");
  // Seed (S2.1.3, Console p3): Hyderabad is out of Pace Tee Ember (it has a stock level with a minimum for it).
  const lines = await stockOutLines(page);
  expect(lines.filter((l) => l.includes("Hyderabad Jubilee Hills store") && l.includes("ENZ-SS27-PACE-TEE-EMBER-M"))).toHaveLength(1);
});
