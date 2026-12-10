import { readFile } from "node:fs/promises";

import { expect, reload, signInAs, test } from "./flow";

// Plan T1.14 S1.14.1 (CSV export) and T1.15 S1.15.4 (top-bar search, Enter opens a result).

test("the Reports CSV download is a file named after the report", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await page.goto("/buying/reports");
  await expect(main.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  const download = main.getByRole("button", { name: "Download as CSV" });

  // Default report: purchase order status.
  await expect(download).toBeVisible();
  const [statusFile] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(statusFile.suggestedFilename()).toMatch(/^status-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/);
  const statusCsv = await readFile((await statusFile.path())!, "utf8");
  expect(statusCsv.split(/\r?\n/).filter(Boolean).length).toBeGreaterThan(1);

  // Another report gives another name.
  await main.getByRole("radio", { name: "Receipts" }).click();
  await expect(main.getByRole("radio", { name: "Receipts" })).toBeChecked();
  await expect(download).toBeVisible();
  const [receiptFile] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(receiptFile.suggestedFilename()).toMatch(/^receipts-.*\.csv$/);
  const receiptCsv = await readFile((await receiptFile.path())!, "utf8");
  expect(receiptCsv).toContain("GRN-000001");
});

test("the supplier invoice register lists the recorded invoices and downloads", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await page.goto("/buying/reports");
  await expect(main.getByRole("button", { name: "Download as CSV" })).toBeVisible();
  await main.getByRole("radio", { name: "Supplier invoices" }).click();
  await expect(main.getByRole("radio", { name: "Supplier invoices" })).toBeChecked();
  await expect(main.getByText("ST-2291").first()).toBeVisible();
  const [invoiceFile] = await Promise.all([page.waitForEvent("download"), main.getByRole("button", { name: "Download as CSV" }).click()]);
  expect(invoiceFile.suggestedFilename()).toMatch(/^invoices-.*\.csv$/);
});

test("the Reports date range rejects an end before the start", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await page.goto("/buying/reports");
  await expect(main.getByRole("button", { name: "Download as CSV" })).toBeVisible();
  await main.getByLabel("From").fill("2026-06-01");
  await main.getByLabel("To").fill("2026-05-31");
  await expect(main.getByText("The end date is before the start date.")).toBeVisible();
});

test("top-bar search 'PO-IN-000212' + Enter opens the PO", async ({ page }) => {
  await signInAs(page, "Sujith");
  const search = page.getByRole("searchbox", { name: /^Search/ });
  await search.fill("PO-IN-000212");
  await expect(page.getByRole("listbox", { name: "Search results" }).getByRole("option").first()).toContainText("PO-IN-000212");
  await search.press("Enter");

  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\?id=po-in-000212$/);
  await expect(page.getByRole("main").getByText("PO-IN-000212", { exact: true })).toBeVisible();
  await expect(search).toHaveValue("");
  await reload(page);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Single jersey 180 gsm in Ember from Shree Textiles Surat");
});

test("top-bar search: '/' focuses the box and a search with no match says so", async ({ page }) => {
  await signInAs(page, "Sujith");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("/");
  const search = page.getByRole("searchbox", { name: /^Search/ });
  await expect(search).toBeFocused();
  await page.keyboard.type("zzqx-no-such-thing");
  await expect(page.getByText(/Nothing matches “zzqx-no-such-thing”/)).toBeVisible();
  await search.press("Enter");
  await expect(page).toHaveURL(/\/today$/);
});
