import { readFile } from "node:fs/promises";
import { type Page } from "@playwright/test";
import { expect, signInAs, test } from "./flow";

// Plan S3.5.1 with S3.4.4 (overview tiles + reports, CSV) and S3.4.6 (global search covers Selling).

/** The big number of an overview tile (the link's second line). */
const tileValue = async (page: Page, label: string) => {
  const tile = page.getByRole("main").getByRole("link", { name: new RegExp(`^${label}`) });
  await expect(tile).toBeVisible();
  return (await tile.locator("[data-numeric]").textContent())!.trim();
};

test("the /selling tiles open the matching filtered lists, and the counts agree", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");

  // Orders not yet shipped → the orders list on the Not yet shipped chip, with as many rows.
  await page.goto("/selling");
  await expect(main.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  const notShipped = Number(await tileValue(page, "Orders not yet shipped"));
  expect(notShipped).toBeGreaterThan(0);
  await main.getByRole("link", { name: /^Orders not yet shipped/ }).click();
  await expect(page).toHaveURL(/\/selling\/orders\/?\?chip=not-shipped$/);
  await expect(main.getByRole("radio", { name: "Not yet shipped" })).toBeChecked();
  await expect(main.getByRole("table")).toHaveAccessibleName(new RegExp(`^${notShipped} of \\d+ orders$`));

  // Open till differences → till sessions on the Difference chip; the seeded Khan Market ₹200 short is there.
  await page.goto("/selling");
  const diffs = Number(await tileValue(page, "Open till differences"));
  expect(diffs).toBeGreaterThanOrEqual(1);
  await main.getByRole("link", { name: /^Open till differences/ }).click();
  await expect(page).toHaveURL(/\/selling\/till-sessions\/?\?chip=difference$/);
  await expect(main.getByRole("radio", { name: "Difference" })).toBeChecked();
  const waiting = main.getByRole("row").filter({ hasText: "Waiting for review" });
  await expect(waiting).toHaveCount(diffs);
  await expect(waiting.filter({ hasText: "Delhi Khan Market store" })).toContainText("₹-200.00");

  // A channel tile → the daily sales summary report.
  await page.goto("/selling");
  await main.getByRole("link", { name: /^Bandra / }).click();
  await expect(page).toHaveURL(/\/selling\/reports\/?\?report=daily-sales$/);
  await expect(main.getByRole("radio", { name: "Daily sales summary" })).toBeChecked();

  // Returns rate → returns by reason.
  await page.goto("/selling");
  await main.getByRole("link", { name: /^Returns rate, 30 days/ }).click();
  await expect(page).toHaveURL(/\/selling\/reports\/?\?report=returns$/);
  await expect(main.getByRole("radio", { name: "Returns by reason" })).toBeChecked();
});

test("Selling reports: each CSV download triggers a file named after the report and the period", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await page.goto("/selling/reports");
  await expect(main.getByRole("heading", { level: 1, name: "Sales reports" })).toBeVisible();
  const download = main.getByRole("button", { name: "Download as CSV" });
  // A period that covers every seeded document, so no report is empty.
  await expect(async () => {
    await main.getByLabel("From").fill("2026-01-01");
    await expect(main.getByLabel("From")).toHaveValue("2026-01-01", { timeout: 500 });
  }).toPass();

  for (const [label, key] of [
    ["Daily sales summary", "daily-sales"],
    ["Tax invoice register", "invoices"],
    ["Credit-note register", "credit-notes"],
    ["Orders not shipped", "not-shipped"],
    ["Returns by reason", "returns"],
    ["Till sessions", "till"],
  ] as const) {
    await main.getByRole("radio", { name: label }).click();
    await expect(main.getByRole("radio", { name: label })).toBeChecked();
    await expect(download).toBeVisible();
    const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
    expect(file.suggestedFilename()).toMatch(new RegExp(`^selling-${key}-2026-01-01-\\d{4}-\\d{2}-\\d{2}\\.csv$`));
    const csv = await readFile((await file.path())!, "utf8");
    // A header line and at least one row.
    expect(csv.split(/\r?\n/).filter(Boolean).length).toBeGreaterThan(1);
  }

  // A period with nothing in it offers no download.
  await main.getByLabel("From").fill("2020-01-01");
  await main.getByLabel("To").fill("2020-01-01");
  await expect(main.getByText("Nothing in this period.")).toBeVisible();
  await expect(download).toHaveCount(0);

  // An end before the start is refused.
  await main.getByLabel("From").fill("2026-06-01");
  await main.getByLabel("To").fill("2026-05-31");
  await expect(main.getByText("The end date is before the start date.")).toBeVisible();
});

test("global search finds a web order number and a till receipt, and Enter opens each", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  const search = page.getByRole("searchbox", { name: /^Search/ });
  const results = page.getByRole("listbox", { name: "Search results" });

  await search.fill("ENZ-100230");
  await expect(results.getByRole("option").first()).toContainText("ENZ-100230");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/selling\/orders\/view\/?\?id=ord-seed-01$/);
  await expect(main.getByRole("heading", { level: 1, name: "ENZ-100230" })).toBeVisible();
  await expect(search).toHaveValue("");

  await search.fill("BD-R-0001");
  await expect(results.getByRole("option").first()).toContainText("BD-R-0001");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/selling\/sales\/view\/?\?id=sale-seed-01$/);
  await expect(main.getByRole("heading", { level: 1, name: "BD-R-0001" })).toBeVisible();
});

test("global search respects Selling access: a designer finds no order", async ({ page }) => {
  await signInAs(page, "Kabir Menon");
  const search = page.getByRole("searchbox", { name: /^Search/ });
  await search.fill("ENZ-100230");
  await expect(page.getByText(/Nothing matches “ENZ-100230”/)).toBeVisible();
});
