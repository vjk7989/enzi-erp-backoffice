import { currentStep, expect, reload, test, useConsoleAs } from "./flow";

// Plan T1.16 S1.16.1 "reset demo data": changes are saved in this browser; Settings puts the seed back.
test("resetting the demo data in Settings brings the seed back", async ({ page }) => {
  const main = page.getByRole("main");
  const userCard = page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: /Switch the demo user/ });
  await page.goto("/today");
  await useConsoleAs(page, "Aditi Rao");

  // Change 1: PO-IN-000218 goes from sent to confirmed.
  await page.goto("/buying/purchase-orders/view?id=po-in-000218");
  await expect(currentStep(page)).toHaveText("Sent");
  await main.getByRole("button", { name: "Mark confirmed" }).click();
  await expect(currentStep(page)).toHaveText("Confirmed");

  // Change 2: Metro Trims goes on hold.
  await page.goto("/buying/suppliers/view?id=sup-metro");
  await main.getByRole("button", { name: "Put on hold" }).click();
  const dialog = page.getByRole("dialog", { name: "Put Metro Trims on hold?" });
  await dialog.getByLabel("Why are you holding them?").fill("Reset test");
  await dialog.getByRole("button", { name: "Put on hold" }).click();
  await expect(main.getByRole("button", { name: "Release from hold" })).toBeVisible();

  // Both survive a reload.
  await reload(page);
  await expect(main.getByRole("button", { name: "Release from hold" })).toBeVisible();

  // Backing out of the confirm dialog changes nothing.
  await page.goto("/settings");
  await expect(main.getByRole("heading", { level: 1, name: "Settings for this demo" })).toBeVisible();
  await main.getByRole("button", { name: "Reset demo data" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Reset the demo data?" });
  await confirm.getByRole("button", { name: "Keep it" }).click();
  await expect(confirm).toBeHidden();
  await expect(userCard).toHaveAccessibleName("Signed in as Aditi Rao. Switch the demo user");

  // Reset, confirmed.
  await main.getByRole("button", { name: "Reset demo data" }).click();
  await confirm.getByRole("button", { name: "Reset the demo data" }).click();
  await expect(page.getByText("The demo data is back to its starting point.")).toBeVisible();
  await expect(userCard).toHaveAccessibleName("Signed in as Sujith. Switch the demo user");

  await page.goto("/buying/purchase-orders/view?id=po-in-000218");
  await expect(currentStep(page)).toHaveText("Sent");
  await reload(page);
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(main.getByRole("button", { name: "Mark confirmed" })).toBeVisible();

  await page.goto("/buying/suppliers/view?id=sup-metro");
  await expect(main.getByRole("button", { name: "Put on hold" })).toBeVisible();
  await expect(main.getByText("Reset test", { exact: true })).toHaveCount(0);
});
