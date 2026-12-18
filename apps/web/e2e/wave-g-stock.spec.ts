import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";

// Plan S-G.21 (wave G, ADR-040): opening stock for a new store is a transfer request from Bhiwandi; an adjustment is reversed
// from the movement register; the stock ageing report shows its buckets.

const SKU = "ENZ-SS27-PACE-TEE-EMBER-M";
const SKU_PAGE = "/stock/sku/view?id=sku-pace-tee-ember-m&place=loc-store-bandra&state=ready";

/** Ready pieces of Pace Tee Ember M at Bandra, from the SKU page. */
async function readyAtBandra(page: Page) {
  await page.goto(SKU_PAGE);
  const cell = page.getByRole("main").getByRole("table", { name: "Pieces per place and state" }).getByRole("row").filter({ hasText: "Mumbai Bandra store" }).getByRole("cell").first();
  await expect(cell).toHaveText(/^\d+$/);
  return Number(await cell.textContent());
}

test("a new store gets 'Plan opening stock': the request is one transfer from Bhiwandi, and the button is then gone", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");

  // 1. Add a store.
  await page.goto("/stock/locations");
  await main.getByRole("link", { name: "New location" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "New location" })).toBeVisible();
  await expect(async () => {
    await main.getByLabel("Location name").fill("E2E Pune store");
    await expect(main.getByLabel("Location name")).toHaveValue("E2E Pune store", { timeout: 500 });
  }).toPass();
  await main.getByLabel("City").fill("Pune");
  await pick(page, "State", "Maharashtra (MH)");
  await main.getByLabel("PIN code").fill("411001");
  await main.getByRole("button", { name: "Save location" }).click();
  await expect(page).toHaveURL(/\/stock\/locations\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1, name: "E2E Pune store" })).toBeVisible();
  const storeUrl = page.url();

  // 2. Plan opening stock from Bandra's sales.
  await main.getByRole("link", { name: "Plan opening stock" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Opening stock for E2E Pune store" })).toBeVisible();
  await expect(main.getByText("Choose a reference store to see the proposal.")).toBeVisible();
  await pick(page, "Reference store", "Mumbai Bandra store");
  const table = main.getByRole("table", { name: "Proposed opening stock" });
  await expect(table.getByRole("row").nth(1)).toBeVisible();
  const total = Number(/Total pieces: (\d+)/.exec((await main.getByText(/^Total pieces: \d+$/).textContent())!)![1]);
  expect(total).toBeGreaterThan(0);
  // A demand % out of range shows no proposal.
  await main.getByLabel("City demand %").fill("0");
  await expect(main.getByText("Use a whole number from 1 to 500.")).toBeVisible();
  await main.getByLabel("City demand %").fill("100");
  await expect(main.getByText(`Total pieces: ${total}`)).toBeVisible();

  // 3. Request it (a double click makes one request).
  await main.getByRole("button", { name: "Request opening stock" }).dblclick();
  const done = main.getByRole("status").filter({ hasText: /is requested\./ });
  await expect(done).toBeVisible();
  const number = /^(\S+) is requested\./.exec((await done.textContent())!)![1];
  await expect(main.getByRole("button", { name: "Request opening stock" })).toBeDisabled();
  await done.getByRole("link", { name: `Open ${number}` }).click();
  await expect(page).toHaveURL(/\/stock\/transfers\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1 })).toContainText(number);
  await expect(main).toContainText("Bhiwandi warehouse");
  await expect(main).toContainText("E2E Pune store");

  // Exactly one transfer goes to the new store.
  await page.goto("/stock/transfers");
  await expect(main.getByRole("row").filter({ hasText: "E2E Pune store" })).toHaveCount(1);

  // 4. Back on the store: no second plan.
  await page.goto(storeUrl);
  await expect(main.getByRole("link", { name: "Edit location" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Plan opening stock" })).toHaveCount(0);
});

test("an adjustment is reversed from the movement register with a reason; stock is back and the row says Reversed", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  const start = await readyAtBandra(page);
  expect(start).toBeGreaterThan(0);

  // 1. Post an adjustment of -1.
  await page.goto("/stock/adjustments/new");
  await pick(page, "SKU", SKU);
  await pick(page, "Place", "Mumbai Bandra store");
  await main.getByLabel("Pieces (+ or -)").fill("-1");
  await main.getByLabel("Note").fill("E2E stain");
  await main.getByRole("button", { name: "Post adjustment" }).click();
  await expect(page).toHaveURL(/\/stock\/adjustments\/view\/?\?id=/);
  expect(await readyAtBandra(page)).toBe(start - 1);

  // 2. Find it in the movement register.
  const openRegister = async () => {
    await page.goto("/stock/reports?report=movements");
    await expect(main.getByRole("heading", { level: 2, name: "Movements register" })).toBeVisible();
    await pick(page, "Place", "Mumbai Bandra store");
    await pick(page, "SKU", SKU);
  };
  await openRegister();
  await pick(page, "Kind", "adjustment");
  const row = main.getByRole("row").filter({ hasText: "adjustment" }).filter({ hasText: "-1" });
  await expect(row).toHaveCount(1);

  // 3. A blank reason is refused; "Keep it" changes nothing.
  await row.getByRole("button", { name: "Reverse…" }).click();
  const dialog = page.getByRole("dialog", { name: "Reverse movement" });
  await expect(dialog).toContainText("Reverse adjustment, removing 1 pieces.");
  await dialog.getByRole("button", { name: "Reverse" }).click();
  await expect(dialog.getByText("Say why this movement is reversed.")).toBeVisible();
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByRole("button", { name: "Reverse…" })).toBeVisible();

  await row.getByRole("button", { name: "Reverse…" }).click();
  await dialog.getByLabel("Reason").fill("Stain washed out");
  await dialog.getByRole("button", { name: "Reverse" }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText("Reversed");
  await expect(row.getByRole("button", { name: "Reverse…" })).toHaveCount(0);

  // 4. The reversal leg is in the register (all kinds) and cannot itself be reversed.
  await pick(page, "Kind", "reversal");
  const leg = main.getByRole("row").filter({ hasText: "reversal" }).filter({ hasText: "Stain washed out" });
  await expect(leg).toHaveCount(1);
  await expect(leg).toContainText("Reversal");
  await expect(leg.getByRole("button", { name: "Reverse…" })).toHaveCount(0);
  expect(await readyAtBandra(page)).toBe(start);

  // 5. The auditor sees the register without the button.
  await switchTo(page, "Anil Mehta");
  await openRegister();
  await expect(main.getByRole("button", { name: "Reverse…" })).toHaveCount(0);
});

test("the stock ageing report shows the four buckets, and they add up to the pieces on hand", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  await page.goto("/stock/reports?report=ageing");
  await expect(main.getByRole("heading", { level: 2, name: "Stock ageing" })).toBeVisible();
  for (const h of ["SKU", "Place", "0-30 days", "31-60 days", "61-90 days", "90+ days", "Total"]) {
    await expect(main.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  }
  const totals = main.getByLabel("Totals");
  const read = async () => {
    const m = /^Total on hand: ([\d.]+) pieces \(0-30 days: ([\d.]+) · 31-60 days: ([\d.]+) · 61-90 days: ([\d.]+) · 90\+ days: ([\d.]+)\)$/.exec((await totals.textContent())!.trim());
    expect(m).not.toBeNull();
    const [total, ...buckets] = m!.slice(1).map(Number);
    expect(buckets.reduce((a, b) => a + b, 0)).toBe(total);
    return total;
  };
  await expect(totals).toBeVisible();
  const all = await read();
  expect(all).toBeGreaterThan(0);

  // One place: fewer pieces, still adding up; every row is that place.
  await pick(page, "Place", "Mumbai Bandra store");
  await expect(main.getByRole("row").nth(1)).toContainText("Mumbai Bandra store");
  await expect(async () => {
    const bandra = await read();
    expect(bandra).toBeGreaterThan(0);
    expect(bandra).toBeLessThan(all);
  }).toPass();
});
