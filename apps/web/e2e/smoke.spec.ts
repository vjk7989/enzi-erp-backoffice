import { expect, signInAs, test } from "./flow";

test("Today loads, and a purchase order opens from Buying", async ({ page }) => {
  await signInAs(page, "Sujith");
  const sidebar = page.getByRole("navigation", { name: "Main" });
  await expect(sidebar).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Good (morning|afternoon|evening)/);

  await sidebar.getByRole("link", { name: "Buying" }).click();
  await sidebar.getByRole("link", { name: "Purchase orders" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders/);

  await page.getByRole("searchbox", { name: "Search purchase orders" }).fill("PO-IN-000212");
  await page.getByRole("cell", { name: "PO-IN-000212" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\/?\?id=po-in-000212$/);
  await expect(page.getByText("Partly received").first()).toBeVisible();
});
