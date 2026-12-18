import { expect, pick, signInAs, switchTo, test } from "./flow";

// E3.7 (ADR-075): a finance user edits the company and adds a GSTIN, the founder adds a store in that state; two refusals.

const GSTIN = "24AAEZD1234A1Z8";

test("a new Gujarat GSTIN is picked up by a new Gujarat store; a wrong check digit and a state with no GSTIN are refused", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");
  await signInAs(page, "Farah Khan");

  // 1. Finance edits the legal name.
  await page.goto("/settings/company");
  await main.getByRole("button", { name: "Edit ENZI India" }).click();
  await dialog.getByLabel("Legal name").fill("ENZI India Retail Pvt Ltd");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByText("ENZI India Retail Pvt Ltd")).toBeVisible();

  // 2. A wrong check digit is refused; the right one is added.
  await page.goto("/settings/gstins");
  await main.getByRole("button", { name: "Add GSTIN" }).click();
  await dialog.getByLabel("GSTIN", { exact: true }).fill("24AAEZD1234A1Z0");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText(/It should be 8\.$/)).toBeVisible();
  await dialog.getByLabel("GSTIN", { exact: true }).fill(GSTIN);
  await dialog.getByLabel("Registered address").fill("12 CG Road, Ahmedabad 380009");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("24AAEZD1234A1Z8 is added for Gujarat.")).toBeVisible();
  await expect(main.getByRole("row").filter({ hasText: GSTIN })).toContainText("Gujarat");

  // 3. The founder adds a Gujarat store; it takes the new GSTIN.
  await switchTo(page, "Sujith");
  await page.goto("/stock/locations/new");
  await expect(main.getByRole("heading", { level: 1, name: "New location" })).toBeVisible();
  await expect(async () => {
    await main.getByLabel("Location name").fill("Ahmedabad store");
    await expect(main.getByLabel("Location name")).toHaveValue("Ahmedabad store", { timeout: 500 });
  }).toPass();
  await main.getByLabel("City").fill("Ahmedabad");
  await pick(page, "State", "Gujarat (GJ)");
  await main.getByLabel("PIN code").fill("380009");
  await expect(main).toContainText(`${GSTIN} (Gujarat)`);
  await main.getByRole("button", { name: "Save location" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Ahmedabad store" })).toBeVisible();
  await expect(main.getByText(GSTIN)).toBeVisible();

  await page.goto("/settings/gstins");
  await expect(main.getByRole("row").filter({ hasText: GSTIN })).toContainText("Ahmedabad store");

  // 4. A store in Kerala has no GSTIN: refused.
  await page.goto("/stock/locations/new");
  await expect(async () => {
    await main.getByLabel("Location name").fill("Kochi store");
    await expect(main.getByLabel("Location name")).toHaveValue("Kochi store", { timeout: 500 });
  }).toPass();
  await pick(page, "State", "Kerala (KL)");
  await main.getByLabel("PIN code").fill("682001");
  await main.getByRole("button", { name: "Save location" }).click();
  await expect(main.getByText("ENZI India has no GSTIN for Kerala. Add one in Settings, GSTINs first.")).toBeVisible();
  await expect(page).toHaveURL(/\/stock\/locations\/new\/?$/);
});
