import { expect, pick, reload, signInAs, switchTo, test, viewUrl } from "./flow";

// Plan Phase 1b SB1.2 / SB3.1: PO template → approve → PO, with the rate from the supplier price list
// (seed: Shree · FAB-JER-BON agreed at ₹312 from 2026-01-01).

test("sourcing creates a template and sends it; Sujith approves; a PO started from it is prefilled with the agreed rate", async ({ page }) => {
  const main = page.getByRole("main");
  const name = "E2E bone jersey restock";

  await signInAs(page, "Aditi Rao");
  await page.goto("/buying/templates/new");
  await expect(main.getByRole("heading", { level: 1, name: "New PO template" })).toBeVisible();
  await pick(page, "Supplier", "Shree Textiles Surat"); // first, so the form is hydrated before typing
  await main.getByLabel("Template name").fill(name);
  await pick(page, "Material, line 1", /^FAB-JER-BON/);
  await main.getByLabel("Quantity, line 1").fill("500");
  // Rate left blank: it comes from the price list when the order is raised.
  await main.getByRole("button", { name: "Save template" }).click();
  await expect(page).toHaveURL(/\/buying\/templates\/view\/?\?id=[^&]+$/);
  const tplUrl = page.url();
  await expect(main.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(main.getByText("Draft", { exact: true })).toBeVisible();
  await expect(main.getByRole("cell", { name: "From the price list" })).toBeVisible();
  // A draft cannot start an order yet.
  await expect(main.getByRole("link", { name: "Start a PO from this template" })).toHaveCount(0);

  await main.getByRole("button", { name: "Send for approval" }).click();
  await expect(main.getByText("Awaiting approval", { exact: true })).toBeVisible();
  // Sourcing cannot approve its own template.
  await expect(main.getByRole("button", { name: "Approve this template" })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Start a PO from this template" })).toHaveCount(0);
  await reload(page);
  await expect(main.getByText("Awaiting approval", { exact: true })).toBeVisible();

  await switchTo(page, "Sujith");
  await page.goto(tplUrl);
  await main.getByRole("button", { name: "Approve this template" }).click();
  await expect(main.getByText("Approved", { exact: true })).toBeVisible();
  await reload(page);
  await expect(main.getByText("Approved", { exact: true })).toBeVisible();

  // Sourcing starts a PO from it: supplier and lines are prefilled, the rate is the agreed one.
  await switchTo(page, "Aditi Rao");
  await page.goto(tplUrl);
  await main.getByRole("link", { name: "Start a PO from this template" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/new\?fromTemplate=/);
  await expect(main.getByRole("combobox", { name: "Supplier" })).toHaveText("Shree Textiles Surat");
  await expect(main.getByRole("combobox", { name: "Material, line 1" })).toHaveText("FAB-JER-BON · Single jersey 180 gsm in Bone");
  await expect(main.getByLabel("Quantity, line 1")).toHaveValue("500");
  await expect(main.getByLabel("What it is for")).toHaveValue(name);
  const rate = main.getByLabel("Rate, line 1");
  await expect(rate).toHaveValue("312");
  await expect(main.getByText("Agreed rate ₹312", { exact: true })).toBeVisible();
  const above = main.getByText(/above the agreed rate$/);
  await expect(above).toHaveCount(0);

  // A higher rate shows the amber note with the difference; back at the agreed rate it goes away.
  await rate.fill("330");
  await expect(above).toHaveText("₹18 above the agreed rate");
  await rate.fill("312.01");
  await expect(above).toHaveText("₹0.01 above the agreed rate");
  await rate.fill("312");
  await expect(above).toHaveCount(0);
  // A lower rate is not flagged.
  await rate.fill("300");
  await expect(above).toHaveCount(0);
  await expect(main.getByText("Agreed rate ₹312", { exact: true })).toBeVisible();
});

test("a template waiting for approval cannot start a PO: the form says so and fills nothing in", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/buying/purchase-orders/new?fromTemplate=tpl-rib-shree");
  await expect(main.getByText("Only an approved template can start an order. Nothing was filled in from it.")).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Supplier" })).toHaveText("Choose a supplier");
  await expect(main.getByLabel("Quantity, line 1")).toHaveValue("");

  await page.goto("/buying/purchase-orders/new?fromTemplate=tpl-does-not-exist");
  await expect(main.getByText("This template could not be found. Nothing was filled in from it.")).toBeVisible();
});

test("sending a template back to draft needs a reason", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  await page.goto(viewUrl("templates", "tpl-rib-shree"));
  await expect(main.getByText("Awaiting approval", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Send it back" }).click();
  await main.getByRole("button", { name: "Send back to draft" }).click();
  await expect(main.getByText("Say why it is sent back.")).toBeVisible();
  await expect(main.getByText("Awaiting approval", { exact: true })).toBeVisible();

  await main.getByLabel("Why is it sent back?").fill("Quantity is too high for one run.");
  await main.getByRole("button", { name: "Send back to draft" }).click();
  await expect(main.getByText("Draft", { exact: true })).toBeVisible();
  await reload(page);
  await expect(main.getByText("Draft", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: "Start a PO from this template" })).toHaveCount(0);
});
