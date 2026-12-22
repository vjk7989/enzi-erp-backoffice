import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";
import { fillStable, postNewEvents } from "./money";

// E7.5 AC6 and AC7: a bundle is made, sold at the Bandra till and invoiced per item; a conversion is posted and Money
// journals it; the key refusals; a store user cannot convert.

const BONE = "ENZ-SS27-PACE-TEE-BONE-M";
const EMBER = "ENZ-SS27-PACE-TEE-EMBER-M";
const SAGE = "ENZ-SS27-FLEX-JOGGER-SAGE-M";

/** The Bandra till with a session open. */
async function openTill(page: Page) {
  const main = page.getByRole("main");
  await page.goto("/selling/till");
  await expect(main.getByRole("heading", { level: 1, name: "Till" })).toBeVisible();
  const open = main.getByRole("button", { name: "Open till" });
  const close = main.getByRole("button", { name: "Close the till" });
  await expect(open.or(close)).toBeVisible();
  if (await open.isVisible()) {
    await fillStable(main.getByLabel("Float (₹)"), "2000");
    await open.click();
  }
  await expect(close).toBeVisible();
}

async function addAtTill(page: Page, code: string) {
  const main = page.getByRole("main");
  await fillStable(main.getByLabel("SKU code"), code);
  await main.getByRole("button", { name: "Add item" }).click();
}

/** Fills the new conversion form: `qty` Bone M into `qty` Ember M at Bhiwandi. */
async function fillConversion(page: Page, qty: string) {
  const main = page.getByRole("main");
  await pick(page, main.getByRole("combobox", { name: "Place" }), /Bhiwandi/);
  await fillStable(main.getByLabel("From item code"), BONE);
  await fillStable(main.getByLabel("Quantity", { exact: true }), qty);
  await fillStable(main.getByLabel("Item code 1"), EMBER);
  await fillStable(main.getByLabel("Quantity 1", { exact: true }), qty);
  await expect(main.getByText(/^Ready here: \d+$/)).toBeVisible();
}

test("bundle and conversion: create a bundle, sell Run kit at the till, convert two tees, Money journals it", async ({ page }) => {
  test.setTimeout(240_000);
  const main = page.getByRole("main");
  const sidebar = page.getByRole("navigation", { name: "Main" });

  // 1. Sourcing: Stock → Bundles shows Run kit; a new bundle's shares add up to its price.
  await signInAs(page, "Aditi Rao");
  await sidebar.getByRole("link", { name: "Stock", exact: true }).click();
  await sidebar.getByRole("link", { name: "Bundles", exact: true }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Bundles" })).toBeVisible();
  await expect(main.getByRole("row").filter({ hasText: "BND-RUN-KIT" })).toContainText("Run kit");
  await main.getByRole("link", { name: "New bundle" }).click();
  await fillStable(main.getByLabel("Code", { exact: true }), "BND-DUO");
  await fillStable(main.getByLabel("Name", { exact: true }), "Duo kit");
  await fillStable(main.getByLabel("Price (₹)"), "4999");
  await fillStable(main.getByLabel("Item code").nth(0), BONE);
  await fillStable(main.getByLabel("Item code").nth(1), SAGE);
  await expect(main.getByText("MRP of items ₹5,798.00")).toBeVisible();
  await main.getByRole("button", { name: "Save bundle" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Duo kit" })).toBeVisible();
  const items = main.getByRole("table", { name: "Items" });
  await expect(items.getByRole("row").filter({ hasText: "Pace Tee · Bone · M" })).toContainText("₹2,154.62");
  await expect(items.getByRole("row").filter({ hasText: "Flex Jogger · Sage · M" })).toContainText("₹2,844.38");
  await expect(items.getByRole("row").filter({ hasText: "Total" })).toContainText("₹4,999.00");

  // 2. Store: Run kit at the till is one cart row; the sale has two lines, the invoice two HSN lines.
  await switchTo(page, "Priya Nair");
  await openTill(page);
  await addAtTill(page, "BND-RUN-KIT");
  await expect(main.getByText("Run kit × 1 · ₹4,999.00")).toBeVisible();
  await expect(main.getByText("Total ₹4,999.00")).toBeVisible();
  await main.getByRole("button", { name: "Take payment" }).click();
  const tender = page.getByRole("dialog", { name: "Take payment" });
  await tender.getByLabel("Card (₹)").fill("4999");
  await tender.getByRole("button", { name: "Complete sale" }).click();
  await expect(page).toHaveURL(/\/selling\/sales\/view\/?\?id=/);
  await expect(main.getByRole("row").filter({ hasText: "· in Run kit" })).toHaveCount(2);
  const print = await main.getByRole("region", { name: "Payment" }).getByRole("link").getAttribute("href");
  await page.goto(print!.replace("/print", "/view"));
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  const lines = main.getByRole("table").locator("tbody tr");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0).getByRole("cell").nth(1)).toHaveText("6109");
  await expect(lines.nth(1).getByRole("cell").nth(1)).toHaveText("6103");

  // 3. Finance: two Bone M become two Ember M with ₹50 of extra cost.
  await switchTo(page, "Farah Khan");
  await page.goto("/stock/conversions");
  await main.getByRole("link", { name: "New conversion" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "New conversion" })).toBeVisible();
  await fillConversion(page, "2");
  await fillStable(main.getByLabel("Extra cost (₹)"), "50");
  await main.getByRole("button", { name: "Post conversion" }).click();
  await expect(page.getByText("Conversion CNV-000001 posted.")).toBeVisible();
  await expect(main.getByRole("heading", { level: 1, name: "CNV-000001" })).toBeVisible();
  await expect(main.getByText("Waiting for the next Money posting run.")).toBeVisible();
  const conversionUrl = page.url();

  // 4. Money posts it; the conversion links its journal, whose lines move the value and clear the extra cost from 1330.
  await postNewEvents(page);
  await page.goto(conversionUrl);
  await main.getByRole("link", { name: /^JE-/ }).click();
  await expect(main.getByText("Conversion CNV-000001", { exact: true })).toBeVisible();
  const journal = main.getByRole("table", { name: "Journal lines" });
  const debit = journal.getByRole("row").filter({ hasText: /^1300 / }).filter({ hasText: "1690.00" });
  await expect(debit.getByRole("cell").nth(1)).toHaveText("1690.00");
  const credit = journal.getByRole("row").filter({ hasText: /^1300 / }).filter({ hasText: "1640.00" });
  await expect(credit.getByRole("cell").nth(2)).toHaveText("1640.00");
  await expect(journal.getByRole("row").filter({ hasText: /^1330 / }).getByRole("cell").nth(2)).toHaveText("50.00");
});

test("refusals: price above MRP, a loose item with its bundle, more than is ready; a store user cannot convert", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");

  await signInAs(page, "Aditi Rao");
  await page.goto("/stock/bundles/edit");
  await expect(main.getByRole("heading", { level: 1, name: "New bundle" })).toBeVisible();
  await fillStable(main.getByLabel("Code", { exact: true }), "BND-DUO");
  await fillStable(main.getByLabel("Name", { exact: true }), "Duo kit");
  await fillStable(main.getByLabel("Price (₹)"), "6000");
  await fillStable(main.getByLabel("Item code").nth(0), BONE);
  await fillStable(main.getByLabel("Item code").nth(1), SAGE);
  await main.getByRole("button", { name: "Save bundle" }).click();
  await expect(main.getByText("The bundle price ₹6,000.00 is above the ₹5,798.00 MRP of its items. Sell at or below MRP.")).toBeVisible();

  await switchTo(page, "Priya Nair");
  await openTill(page);
  await addAtTill(page, EMBER);
  await expect(main.getByText("Pace Tee · Ember · M × 1")).toBeVisible();
  await addAtTill(page, "BND-RUN-KIT");
  await expect(main.getByRole("alert")).toHaveText("Pace Tee · Ember · M is already in this sale. Sell the bundle in a separate sale.");
  await expect(main.getByText(/^Run kit ×/)).toHaveCount(0);

  await page.goto("/stock/conversions");
  await expect(main.getByRole("heading", { level: 1, name: "Conversions" })).toBeVisible();
  await expect(main.getByRole("link", { name: "New conversion" })).toHaveCount(0);

  await switchTo(page, "Farah Khan");
  await page.goto("/stock/conversions/new");
  await expect(main.getByRole("heading", { level: 1, name: "New conversion" })).toBeVisible();
  await fillConversion(page, "999");
  await main.getByRole("button", { name: "Post conversion" }).click();
  await expect(main.getByText(/^Only \d+ Pace Tee · Bone · M are ready at .*Bhiwandi.*\. Convert at most that\.$/)).toBeVisible();
});
