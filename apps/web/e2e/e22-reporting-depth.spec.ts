import { type Locator, type Page } from "@playwright/test";
import { expect, pick, signInAs, test } from "./flow";
import { fillStable, postNewEvents } from "./money";

// E22.7: every E22 report once, as the seeded finance user, on the seed data.

test.beforeEach(async ({ page }) => {
  test.setTimeout(240_000);
  await page.clock.install({ time: new Date("2026-12-22T10:00:00+05:30") });
  await signInAs(page, "Farah Khan");
});

/** The row that has a cell reading exactly `text`. */
const rowOf = (table: Locator, text: string) => table.getByRole("row").filter({ has: table.page().getByRole("cell", { name: text, exact: true }) });

async function openReport(page: Page, id: string) {
  await page.goto(`/money/reports?report=${id}`);
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
}

test("money reports: compare periods, cash flow with its CSV, GST summary", async ({ page }) => {
  const main = page.getByRole("main");
  await postNewEvents(page);

  await openReport(page, "compare");
  await pick(page, main.getByRole("combobox", { name: "Company" }), "ENZI India");
  await pick(page, main.getByRole("combobox", { name: "Basis" }), "Quarter");
  await pick(page, main.getByRole("combobox", { name: "Compare with" }), "Previous period");
  const pnl = main.getByRole("table", { name: "Profit and loss" });
  await expect(pnl.getByRole("columnheader", { name: "Change %" })).toBeVisible();
  await expect(rowOf(pnl, "Revenue").getByRole("cell").nth(4)).toHaveText(/^(–|-?\d+\.\d%)$/);
  const difference = rowOf(main.getByRole("table", { name: "Balance sheet" }), "Difference").getByRole("cell");
  await expect(difference.nth(1)).toHaveText("0.00");
  await expect(difference.nth(2)).toHaveText("0.00");

  await openReport(page, "cash-flow");
  await pick(page, main.getByRole("combobox", { name: "Company" }), "ENZI India");
  const flow = main.getByRole("table", { name: "Cash flow" });
  await expect(rowOf(flow, "Difference").getByRole("cell").nth(2)).toHaveText("0.00");
  await expect(main.getByText("Does not tie")).toHaveCount(0);
  const download = page.waitForEvent("download");
  await main.getByRole("button", { name: "Download CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/-cash-flow-.*\.csv$/);

  await openReport(page, "gst");
  await expect(main.getByText("Prepared from ENZI records. File GSTR-1 and GSTR-3B on the portal.")).toBeVisible();
  const gst = main.getByRole("table", { name: "GST by rate and HSN" });
  const fivePercent = gst
    .getByRole("row")
    .filter({ has: page.locator("td:nth-child(2)").getByText("5", { exact: true }) })
    .filter({ has: page.locator("td:nth-child(3)").getByText("6109", { exact: true }) });
  await expect(fivePercent.first()).toBeVisible();
});

test("trial balance: 2200 opens the general ledger, which closes on the trial balance figure", async ({ page }) => {
  const main = page.getByRole("main");
  await postNewEvents(page);

  await page.goto("/money/journals/trial-balance");
  await expect(main.getByRole("heading", { level: 1, name: "Trial balance" })).toBeVisible();
  await pick(page, main.getByRole("combobox", { name: "Company" }), "ENZI India");
  const row = main.getByRole("row").filter({ has: page.getByRole("link", { name: "2200 CGST output" }) });
  const closing = (await row.getByRole("cell").nth(4).textContent())!.trim();
  expect(closing).toMatch(/^-?\d+\.\d{2}$/);
  await row.getByRole("link", { name: "2200 CGST output" }).click();

  await expect(main.getByRole("heading", { level: 1, name: "General ledger" })).toBeVisible();
  await fillStable(main.getByRole("searchbox", { name: "Search the table" }), "Closing balance");
  await expect(main.getByRole("row").filter({ hasText: "Closing balance" }).getByRole("cell").nth(6)).toHaveText(closing);
});

test("payables: the statement of a supplier with a paid run shows the payment and the closing balance", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("/money/payables/statement?supplier=sup-metro");
  await expect(main.getByRole("heading", { level: 1, name: "Supplier statement" })).toBeVisible();
  // The seeded run PMT-SG-0001 is paid on 2026-12-25, after "today", so the range has to reach past it.
  await fillStable(main.getByLabel("To", { exact: true }), "2026-12-31");
  const table = main.getByRole("table", { name: "Statement in INR" });
  await expect(rowOf(table, "Payment").getByRole("cell").nth(3)).toHaveText("69,440.00");
  const closing = rowOf(table, "Closing balance").getByRole("cell").nth(5);
  await expect(closing).toHaveText(/^-?[\d,]+\.\d{2}$/);
  // The closing balance is the running balance after the last document.
  const rows = table.locator("tbody").getByRole("row");
  const last = await rows.nth((await rows.count()) - 2).getByRole("cell").nth(5).textContent();
  await expect(closing).toHaveText(last!);
});

test("stock: inventory turns by store, and stock value as of yesterday", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("/stock/reports?report=turns");
  await expect(main.getByRole("combobox", { name: "Group by" })).toHaveText("Store");
  await expect(main.getByRole("columnheader", { name: "Turns" })).toBeVisible();

  await page.goto("/money/landed-costs");
  const value = main.getByRole("region", { name: "Stock value" });
  const total = value.locator("p").filter({ hasText: /^Stock value:/ }).locator("strong");
  await expect(total).toHaveText(/\d/);
  const today = (await total.textContent())!;
  await fillStable(value.getByLabel("As of"), "2026-12-21");
  // The seed has no stock movement between yesterday and today, so the total stays.
  await expect(total).toHaveText(today);
});
