import { expect, localDate, pick, reload, test, useConsoleAs } from "./flow";

// Plan T1.7 S1.7.2: put on hold / release (a held supplier cannot get a new PO).
const REASON = "Two short deliveries in a row; waiting on a call with the owner.";

async function fillPoFor(page: import("@playwright/test").Page, supplier: RegExp) {
  const main = page.getByRole("main");
  await page.goto("/buying/purchase-orders/new");
  await pick(page, "Supplier", supplier);
  await pick(page, "Deliver to", "Bhiwandi warehouse");
  await pick(page, "Material, line 1", /^PKG-CTN-5PLY/);
  await main.getByLabel("Quantity, line 1").fill("200");
  await main.getByLabel("Rate, line 1").fill("40");
  await main.getByLabel("Due date, line 1").fill(localDate(20));
}

test("a supplier on hold is refused by the new-PO form with the reason, and accepted again once released", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("/today");
  await useConsoleAs(page, "Aditi Rao");

  // Put PackCraft on hold; the reason is required.
  await page.goto("/buying/suppliers/view?id=sup-packcraft");
  await main.getByRole("button", { name: "Put on hold" }).click();
  const dialog = page.getByRole("dialog", { name: "Put PackCraft Bhiwandi on hold?" });
  await expect(dialog.getByRole("button", { name: "Put on hold" })).toBeDisabled();
  await dialog.getByLabel("Why are you holding them?").fill(REASON);
  await dialog.getByRole("button", { name: "Put on hold" }).click();
  await expect(dialog).toBeHidden();
  await reload(page);
  await expect(main.getByText(REASON, { exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: "Release from hold" })).toBeVisible();

  // The new-PO form refuses it and says why.
  await fillPoFor(page, /^PackCraft Bhiwandi/);
  await expect(main.getByRole("combobox", { name: "Supplier" })).toHaveText("PackCraft Bhiwandi · on hold");
  await main.getByRole("button", { name: "Save and send" }).click();
  await expect(main.getByText("Some fields need another look. They are marked below.")).toBeVisible();
  const supplierError = main.getByRole("alert").filter({ hasText: "PackCraft Bhiwandi is on hold" });
  await expect(supplierError).toContainText(REASON.replace(/\.$/, ""));
  await expect(supplierError).toContainText("Release the hold before raising a new order.");
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/new$/);

  // Release the hold; the form accepts the supplier.
  await page.goto("/buying/suppliers/view?id=sup-packcraft");
  await main.getByRole("button", { name: "Release from hold" }).click();
  await expect(main.getByRole("button", { name: "Put on hold" })).toBeVisible();
  await reload(page);
  await expect(main.getByText(REASON, { exact: true })).toBeHidden();

  await fillPoFor(page, /^PackCraft Bhiwandi/);
  await expect(main.getByRole("combobox", { name: "Supplier" })).toHaveText("PackCraft Bhiwandi");
  await main.getByRole("button", { name: "Save and send" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\?id=[^&]+$/);
  await reload(page);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/from PackCraft Bhiwandi$/);
});

test("the new-PO form's hold message reads as clean sentences when the reason ends with a full stop", async ({ page }) => {
  // Seeded: Padma Garments Dhaka is on hold, reason "... Released once the next order ships on time."
  await page.goto("/today");
  await useConsoleAs(page, "Aditi Rao");
  await page.goto("/buying/purchase-orders/new");
  await pick(page, "Supplier", /^Padma Garments Dhaka/);
  await page.getByRole("main").getByRole("button", { name: "Save draft" }).click();
  const supplierError = page.getByRole("main").getByRole("alert").filter({ hasText: "Padma Garments Dhaka is on hold" });
  await expect(supplierError).toContainText("Released once the next order ships on time.");
  await expect(supplierError).not.toContainText("..");
});
