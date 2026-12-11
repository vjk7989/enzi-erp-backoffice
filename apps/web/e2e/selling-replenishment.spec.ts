import { type Page } from "@playwright/test";
import { expect, signInAs, test } from "./flow";

// Plan S3.5.1 / S3.4.3 (ADR-034 §10): replenishment reads real store sales from the ledger, so a till sale at Bandra changes
// Bandra's suggestion at once.

const SKU = "Pace Tee · Ember · M";
const STORE = "Mumbai Bandra store";

/** Narrows the paged suggestions table to the SKU, so a row on a later page is not missed. */
async function searchSku(page: Page) {
  const box = page.getByRole("main").getByRole("searchbox", { name: "Search the table" });
  await expect(async () => {
    await box.fill(SKU);
    await expect(box).toHaveValue(SKU, { timeout: 500 });
  }).toPass();
}

/** The replenishment row for Bandra and the SKU (absent when Bandra is at or above its minimum). */
const suggestion = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: STORE, exact: true }) })
    .filter({ has: page.getByRole("cell", { name: SKU, exact: true }) });

test("a till sale at Bandra puts Pace Tee Ember M below its minimum and the replenishment suggestion appears with the new need", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Priya Nair");

  // Before: Bandra is at or above its minimum (2) for Ember M, so there is no suggestion.
  await page.goto("/stock/replenishment");
  await expect(main.getByRole("heading", { level: 1, name: "Replenishment" })).toBeVisible();
  const linesBefore = Number(/^(\d+) lines? (is|are) below minimum/.exec((await main.getByText(/lines? (is|are) below minimum/).textContent())!)![1]);
  await searchSku(page);
  // Other stores' rows for the SKU may show; Bandra's does not.
  await expect(suggestion(page)).toHaveCount(0);

  // Sell Ember M at the Bandra till (the seeded session is open) until one is left.
  await page.goto("/selling/till");
  await main.getByRole("radio", { name: "Pace Tee" }).click();
  await main.getByRole("radio", { name: "Ember" }).click();
  const size = main.getByRole("listitem").filter({ has: page.getByRole("button", { name: "M", exact: true }) });
  const ready = Number(/(\d+) ready here/.exec((await size.textContent())!)![1]);
  expect(ready).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < ready - 1; i++) await size.getByRole("button", { name: "M", exact: true }).click();
  await expect(main.getByText(`Pace Tee · Ember · M × ${ready - 1}`)).toBeVisible();
  await main.getByRole("button", { name: "Take payment" }).click();
  const tender = page.getByRole("dialog", { name: "Take payment" });
  const total = /Total to pay (.*)$/.exec((await tender.getByText(/^Total to pay /).textContent())!)![1];
  await tender.getByLabel("Card (₹)").fill(total.replace(/[^\d.]/g, ""));
  await tender.getByRole("button", { name: "Complete sale" }).click();
  await expect(page).toHaveURL(/\/selling\/sales\/view\/?\?id=/);

  // After: the suggestion is there, from 1 ready, with need = maximum 8 − 1.
  await page.goto("/stock/replenishment");
  await searchSku(page);
  await expect(suggestion(page)).toHaveCount(1);
  await expect(suggestion(page)).toContainText("Below minimum: 1 ready, minimum 2, maximum 8.");
  const cells = suggestion(page).getByRole("cell");
  await expect(cells.filter({ hasText: /^7$/ }).first()).toBeVisible();
  await expect(main.getByText(new RegExp(`^${linesBefore + 1} lines are below minimum`))).toBeVisible();
});
