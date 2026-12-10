import { expect, reload, test, useConsoleAs } from "./flow";

// Plan "Shared rules": only the founder edits price on a non-draft PO (T1.5 S1.5.4).
test("a sent PO's rate is read-only for sourcing and editable for the founder", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("/buying/purchase-orders/view?id=po-in-000218");
  await expect(main.getByText("PO-IN-000218", { exact: true })).toBeVisible();

  // Sourcing: price fields locked, quantity still open.
  await useConsoleAs(page, "Aditi Rao");
  await main.getByRole("link", { name: "Change this order" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Change this order" })).toBeVisible();
  await expect(main.getByLabel("Rate, line 1")).toHaveValue("340");
  await expect(main.getByLabel("Rate, line 1")).toBeDisabled();
  await expect(main.getByLabel("Tax percent, line 1")).toBeDisabled();
  await expect(main.getByLabel("Quantity, line 1")).toBeEnabled();
  await expect(main.getByText("Only the founder changes prices once an order is sent.").first()).toBeVisible();

  // Founder: rate editable, the change saves and survives a reload.
  await useConsoleAs(page, "Sujith");
  const rate = main.getByLabel("Rate, line 1");
  await expect(rate).toBeEnabled();
  await rate.fill("355");
  await main.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\?id=po-in-000218$/);

  await reload(page);
  await expect(main.getByRole("row", { name: /₹355 a metre/ })).toBeVisible();
  await expect(main.getByText("₹2,84,000", { exact: true })).toBeVisible(); // 800 m × ₹355

  // Back as sourcing, the saved rate shows and is still locked.
  await useConsoleAs(page, "Aditi Rao");
  await page.goto("/buying/purchase-orders/edit?id=po-in-000218");
  await expect(main.getByLabel("Rate, line 1")).toHaveValue("355");
  await expect(main.getByLabel("Rate, line 1")).toBeDisabled();
});

test("a draft PO's rate stays editable for sourcing", async ({ page }) => {
  await page.goto("/today");
  await useConsoleAs(page, "Aditi Rao");
  await page.goto("/buying/purchase-orders/edit?id=po-in-000219");
  await expect(page.getByRole("main").getByLabel("Rate, line 1")).toBeEnabled();
});
