import { type Page } from "@playwright/test";
import { expect, pick, reload, signInAs, switchTo, test } from "./flow";

// Plan Phase 2 S2.2.2 / S2.4.1 (ADR-032 addendum 4): Requested → Picked → Dispatched (on the way at the destination) →
// Received short → Resolve the difference (found / courier / write-off with reason) → Closed. A store user acts only at its own place.

const SKU = "Pace Tee · Ember · M";
const skuUrl = "/stock/sku/view?id=sku-pace-tee-ember-m";

/** The SKU page's "Why N and not M" row of a place, as cells: Ready, Reserved, Held, Awaiting, Rejected, Rework, On the way, Buffer, Sellable. */
const placeRow = (page: Page, place: string) =>
  page
    .getByRole("main")
    .getByRole("table", { name: "Pieces per place and state" })
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: place, exact: true }) })
    .getByRole("cell");

test("warehouse requests, picks and dispatches 5 to Bandra; Priya receives 2 short, resolves found 1 + write-off 1, and it closes", async ({ page }) => {
  const main = page.getByRole("main");
  const status = main.getByText(/^(Requested|Picked|On the way|Received short|Closed)$/).first();

  // Rajesh asks for 5 Ember M from Bhiwandi (14 ready, ENZI India) to Bandra.
  await signInAs(page, "Rajesh Patil");
  await page.goto(skuUrl);
  await expect(placeRow(page, "Mumbai Bandra store")).toHaveText(["3", "0", "0", "0", "0", "0", "0", "2", "1"]);
  await page.goto("/stock/transfers/new");
  await expect(main.getByRole("heading", { level: 1, name: "New transfer" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "From" })).toHaveText("Bhiwandi warehouse");
  await pick(page, "To", "Mumbai Bandra store");
  await pick(page, "SKU", SKU);
  await expect(main.getByText("Available to send from Bhiwandi warehouse: 14")).toBeVisible();
  // Nothing entered is refused.
  await main.getByRole("button", { name: "Request the transfer" }).click();
  await expect(page).toHaveURL(/\/stock\/transfers\/new/);
  await main.getByLabel("Quantity").fill("5");
  await main.getByRole("button", { name: "Request the transfer" }).click();
  await expect(page).toHaveURL(/\/stock\/transfers\/view\/?\?id=/);
  const number = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  expect(number).toMatch(/^TR-\d{6}$/);
  expect(number).not.toBe("TR-000004"); // the seed's last
  await expect(main.getByText("Bhiwandi warehouse to Mumbai Bandra store")).toBeVisible();
  await expect(status).toHaveText("Requested");
  const transferUrl = page.url();

  // Pick all 5, then dispatch.
  await expect(main.getByLabel(SKU)).toHaveValue("5");
  await main.getByRole("button", { name: "Pick", exact: true }).click();
  await expect(status).toHaveText("Picked");
  await main.getByRole("button", { name: "Dispatch" }).click();
  await expect(status).toHaveText("On the way");
  await expect(main.getByRole("button", { name: "Cancel the transfer" })).toHaveCount(0);
  await reload(page);
  await expect(status).toHaveText("On the way");

  // The destination shows it on the way; Bhiwandi's ready drops by 5.
  await page.goto(skuUrl);
  await expect(placeRow(page, "Mumbai Bandra store")).toHaveText(["3", "0", "0", "0", "0", "0", "5", "2", "1"]);
  await expect(placeRow(page, "Bhiwandi warehouse").first()).toHaveText("9");

  // Priya counts 3 of 5.
  await switchTo(page, "Priya Nair");
  await page.goto(transferUrl);
  await expect(status).toHaveText("On the way");
  await expect(main.getByText("Count what arrived")).toBeVisible();
  await expect(main.getByLabel(SKU)).toHaveValue("5");
  // More than was sent is refused.
  await main.getByLabel(SKU).fill("6");
  await main.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(main.getByRole("alert")).toContainText(/count again/i);
  await expect(status).toHaveText("On the way");
  await main.getByLabel(SKU).fill("3");
  await main.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(status).toHaveText("Received short");
  const line = main.getByRole("table").first().getByRole("row").filter({ hasText: SKU });
  await expect(line.getByRole("cell")).toHaveText([SKU, "5", "5", "3", "2"]);

  // Before the resolution, Priya's Today has the item.
  const todayItem = main.getByText(`Transfer ${number} received 2 short: resolve the difference`, { exact: true });
  await page.goto("/today");
  await expect(todayItem).toBeVisible();

  // Resolve: found 1, write off 1 with a reason.
  await page.goto(transferUrl);
  await main.getByRole("button", { name: "Resolve the difference" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Resolve the difference" })).toBeVisible();
  await expect(sheet.getByText(`${SKU} · 2 missing`)).toBeVisible();
  const done = sheet.getByRole("button", { name: "Resolve the difference" });
  await expect(sheet.getByRole("status")).toHaveText("0 of 2 pieces accounted for");
  await expect(done).toBeDisabled();
  await sheet.getByLabel("Found").fill("1");
  await expect(sheet.getByRole("status")).toHaveText("1 of 2 pieces accounted for");
  await expect(done).toBeDisabled();
  // Over-accounting (found 1 + write off 2 = 3 of 2) is not allowed.
  await sheet.getByLabel("Write off").fill("2");
  await expect(done).toBeDisabled();
  await sheet.getByLabel("Write off").fill("1");
  await expect(sheet.getByRole("status")).toHaveText("2 of 2 pieces accounted for");
  // A write-off needs a reason; blanks do not count.
  await expect(sheet.getByText("Needed because some pieces are written off.")).toBeVisible();
  await expect(done).toBeDisabled();
  await sheet.getByLabel("Reason for the write-off").fill("   ");
  await expect(done).toBeDisabled();
  await sheet.getByLabel("Reason for the write-off").fill("Torn carton, one tee lost in transit");
  await expect(done).toBeEnabled();
  await done.click();
  await expect(sheet).toBeHidden();
  await expect(status).toHaveText("Closed");
  await expect(main.getByText("Torn carton, one tee lost in transit")).toBeVisible();
  await reload(page);
  await expect(status).toHaveText("Closed");
  await expect(main.getByRole("button", { name: "Resolve the difference" })).toHaveCount(0);

  // 3 received + 1 found are ready at Bandra; nothing is on the way any more.
  await page.goto(skuUrl);
  await expect(placeRow(page, "Mumbai Bandra store")).toHaveText(["7", "0", "0", "0", "0", "0", "0", "2", "5"]);

  // After the resolution the Today item is gone (the seeded TR-000002 one stays).
  await page.goto("/today");
  await expect(main.getByText(/^Transfer TR-000002 received \d+ short: resolve the difference$/)).toBeVisible();
  await expect(todayItem).toHaveCount(0);
});

test("Priya cannot receive a transfer to another store, but can resolve her own store's seeded short receipt", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Priya Nair");

  // TR-000003 is on its way to Hyderabad.
  await page.goto("/stock/transfers");
  await main.getByRole("link", { name: "TR-000003" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "TR-000003" })).toBeVisible();
  await expect(main.getByText("Bhiwandi warehouse to Hyderabad Jubilee Hills store")).toBeVisible();
  await expect(main.getByText("On the way", { exact: true }).first()).toBeVisible();
  await expect(main.getByRole("button", { name: "Receive", exact: true })).toHaveCount(0);
  await expect(main.getByText("Count what arrived")).toHaveCount(0);
  await expect(main.getByRole("spinbutton")).toHaveCount(0);

  // Her own store's TR-000002 (received short) is hers to resolve.
  await page.goto("/stock/transfers");
  await main.getByRole("link", { name: "TR-000002" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "TR-000002" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Resolve the difference" })).toBeVisible();
});
