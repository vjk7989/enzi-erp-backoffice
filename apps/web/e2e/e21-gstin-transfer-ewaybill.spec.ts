import { type Page } from "@playwright/test";
import { expect, pick, signInAs, test } from "./flow";

// E21.5: a stock transfer between two of our own GSTINs gets a tax invoice at dispatch; over ₹50,000 it also needs e-way bill fields first.

const GSTIN_MH = "27AAEZD1234A1Z5";
const GSTIN_DL = "07AAEZD1234A1Z6";
const main = (page: Page) => page.getByRole("main");
const status = (page: Page) => main(page).getByText(/^(Requested|Picked|On the way|Received short|Closed)$/).first();

test("TR-000005 is picked and dispatched, its tax invoice is made, listed from the overview; TR-000004 needs none", async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.install({ time: new Date("2026-12-20T10:00:00+05:30") });
  await signInAs(page, "Rajesh Patil");

  // 1. Pick and dispatch the Delhi transfer.
  await page.goto("/stock/transfers/view?id=tr-seed-5");
  await expect(main(page).getByRole("heading", { level: 1, name: "TR-000005" })).toBeVisible();
  await expect(main(page).getByRole("link", { name: "Tax invoice" })).toBeVisible();
  await expect(status(page)).toHaveText("Requested");
  await main(page).getByRole("button", { name: "Pick", exact: true }).click();
  await expect(status(page)).toHaveText("Picked");
  await main(page).getByRole("button", { name: "Dispatch" }).click();
  await expect(page.getByText("TR-000005 is on its way.").first()).toBeVisible();
  await expect(status(page)).toHaveText("On the way");

  // 2. Its tax invoice.
  await main(page).getByRole("link", { name: "Tax invoice" }).click();
  await expect(page).toHaveURL(/\/warehouse\/transfer-docs\/view\/?\?id=tr-seed-5/);
  const invoice = main(page).getByRole("article");
  await expect(invoice.getByText("ST27-000001", { exact: true })).toBeVisible();
  await expect(invoice.getByText(GSTIN_MH)).toBeVisible();
  await expect(invoice.getByText(GSTIN_DL)).toBeVisible();
  await expect(invoice.getByText("Place of supply: Delhi (07)")).toBeVisible();
  await expect(invoice.getByText(/^₹1,134(\.00)?$/)).toBeVisible();
  await expect(invoice.getByText(/^₹23,814(\.00)?$/)).toBeVisible();

  // 3. The overview lists it.
  await page.goto("/warehouse");
  await main(page).getByRole("link", { name: "Transfer tax invoices" }).click();
  await expect(main(page).getByRole("heading", { level: 1, name: "Transfer tax invoices" })).toBeVisible();
  const row = main(page).getByRole("row").filter({ has: page.getByRole("link", { name: "ST27-000001", exact: true }) });
  await expect(row).toContainText("TR-000005");
  await expect(row).toContainText("₹23,814.00");
  await expect(row.getByRole("link", { name: "ST27-000001", exact: true })).toHaveAttribute("href", /\/warehouse\/transfer-docs\/view\/?\?id=tr-seed-5/);

  // 4. Bhiwandi and Bandra share a GSTIN: no link, and the page says why.
  await page.goto("/stock/transfers/view?id=tr-seed-4");
  await expect(main(page).getByRole("heading", { level: 1, name: "TR-000004" })).toBeVisible();
  await expect(main(page).getByText("Bhiwandi warehouse to Mumbai Bandra store")).toBeVisible();
  await expect(main(page).getByRole("link", { name: "Tax invoice" })).toHaveCount(0);
  await page.goto("/warehouse/transfer-docs/view?id=tr-seed-4");
  await expect(main(page).getByText(`Bhiwandi warehouse and Mumbai Bandra store share GSTIN ${GSTIN_MH}, so this transfer needs no tax document.`)).toBeVisible();
});

test("a ₹58,800 transfer is refused at dispatch until its invoice carries the e-way bill fields", async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.install({ time: new Date("2026-12-20T10:00:00+05:30") });
  await signInAs(page, "Rajesh Patil");

  // 1. Request 50 Flex Jogger from Bhiwandi to Khan Market, then pick it.
  await page.goto("/stock/transfers/new");
  await expect(main(page).getByRole("heading", { level: 1, name: "New transfer" })).toBeVisible();
  await pick(page, "To", "Delhi Khan Market store");
  await pick(page, "SKU", "Flex Jogger · Charcoal · S");
  await expect(main(page).getByText(/^Available to send from Bhiwandi warehouse: \d+/)).toBeVisible();
  await main(page).getByLabel("Quantity").fill("50");
  await main(page).getByRole("button", { name: "Request the transfer" }).click();
  await expect(page).toHaveURL(/\/stock\/transfers\/view\/?\?id=/);
  const number = (await main(page).getByRole("heading", { level: 1 }).textContent())!.trim();
  expect(number).toMatch(/^TR-\d{6}$/);
  const transferUrl = page.url();
  await main(page).getByRole("button", { name: "Pick", exact: true }).click();
  await expect(status(page)).toHaveText("Picked");

  // 2. Dispatch is refused before any invoice exists.
  await main(page).getByRole("button", { name: "Dispatch" }).click();
  await expect(main(page).getByRole("alert")).toHaveText(`${number} is worth ₹58,800, over ₹50,000, so it needs an e-way bill. Open its tax invoice, make it, and enter the e-way bill before dispatch.`);
  await expect(status(page)).toHaveText("Picked");

  // 3. Make the invoice and save the vehicle only: the next refusal names what is missing.
  await main(page).getByRole("link", { name: "Tax invoice" }).click();
  await expect(page).toHaveURL(/\/warehouse\/transfer-docs\/view\/?\?id=/);
  await expect(main(page).getByText("Preview: the tax invoice is not made yet.")).toBeVisible();
  await main(page).getByRole("button", { name: "Make tax invoice" }).click();
  await expect(page.getByText(/^ST27-\d{6} is made\.$/).first()).toBeVisible();
  const card = main(page).getByLabel("E-way bill", { exact: true });
  await expect(card.getByText("Needed before dispatch: over ₹50,000.")).toBeVisible();
  const stNumber = (await main(page).getByRole("article").getByText(/^ST27-\d{6}$/).textContent())!.trim();
  await card.getByLabel("Vehicle number").fill("mh 04 ab 1234");
  await card.getByRole("button", { name: "Save e-way bill" }).click();
  await expect(page.getByText("E-way bill saved.").first()).toBeVisible();
  await expect(card.getByLabel("Vehicle number")).toHaveValue("MH04AB1234");
  await page.goto(transferUrl);
  await expect(status(page)).toHaveText("Picked");
  await main(page).getByRole("button", { name: "Dispatch" }).click();
  await expect(main(page).getByRole("alert")).toHaveText(`Enter the distance and e-way bill number on ${stNumber} before dispatch. It is over ₹50,000, so it needs an e-way bill.`);

  // 4. Fill the rest; dispatch goes through and the invoice turns read-only.
  await main(page).getByRole("link", { name: "Tax invoice" }).click();
  await card.getByLabel("Distance (km)").fill("1400");
  await card.getByLabel("E-way bill number").fill("123456789012");
  await card.getByRole("button", { name: "Save e-way bill" }).click();
  await expect(page.getByText("E-way bill saved.").first()).toBeVisible();
  await page.goto(transferUrl);
  await main(page).getByRole("button", { name: "Dispatch" }).click();
  await expect(page.getByText(`${number} is on its way.`).first()).toBeVisible();
  await expect(status(page)).toHaveText("On the way");

  await main(page).getByRole("link", { name: "Tax invoice" }).click();
  const invoice = main(page).getByRole("article");
  await expect(invoice.getByText("Vehicle: MH04AB1234")).toBeVisible();
  await expect(invoice.getByText("Distance: 1400 km")).toBeVisible();
  await expect(invoice.getByText("E-way bill: 123456789012")).toBeVisible();
  await expect(card.getByLabel("Vehicle number")).toBeDisabled();
  await expect(card.getByLabel("E-way bill number")).toBeDisabled();
  await expect(card.getByRole("button", { name: "Save e-way bill" })).toHaveCount(0);
});
