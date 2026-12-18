import { expect, localDate, pick, signInAs, switchTo, test } from "./flow";

// E2.5 (epic E2, tax master): finance adds an HSN code and changes a rate from a future date, moves Men tops to another
// code, and a new style on that code shows the rate hint. Key refusals; a store user sees the page read-only.

test("finance adds HSN 6114, changes 6109 from a future date and moves Men tops to 6105; refusals; a store user is read-only", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");
  const row = (code: string) => main.getByRole("row").filter({ hasText: code });
  const heading = main.getByRole("heading", { level: 1, name: "Tax master" });

  // 1. Finance adds HSN 6114; a duplicate 6109 is refused.
  await signInAs(page, "Farah Khan");
  await page.goto("/stock/styles/tax");
  await expect(heading).toBeVisible();
  await main.getByRole("button", { name: "Add HSN code" }).click();
  await dialog.getByLabel("HSN code").fill("6109");
  await dialog.getByLabel("Description").fill("Duplicate");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).not.toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("HSN code").fill("6114");
  await dialog.getByLabel("Description").fill("Other garments, knitted");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("HSN 6114 is added.")).toBeVisible();
  await main.getByRole("searchbox", { name: "Search the table" }).fill("6114");
  await expect(row("6114")).toContainText("Other garments, knitted");
  await main.getByRole("searchbox", { name: "Search the table" }).fill("");

  // 2. Ticking 6109: a start date of today is refused; a future date shows as the next change.
  await main.getByRole("checkbox", { name: "Select 6109" }).check();
  await main.getByRole("button", { name: "Change rate for 1 code" }).click();
  await dialog.getByLabel("Starts on").fill(localDate(0));
  await pick(page, "GST rate", "5%");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog.getByText(/^A new rate starts tomorrow at the earliest \(/)).toBeVisible();
  await dialog.getByLabel("Starts on").fill("2027-04-01");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("HSN 6109 changes to 5% from 1 Apr 2027.")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(row("6109")).toContainText("5% from 1 Apr 2027");

  // 3. Moving styles needs money.post (a buyer is read-only), so finance moves Men tops from 6109 to 6105.
  await main.getByRole("button", { name: "Move styles" }).click();
  await pick(page, "From HSN code", /^6109/);
  await pick(page, "To HSN code", /^6105/);
  await pick(page, "Department", /^Men tops$/);
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("3 styles and 1 department now use HSN 6105.")).toBeVisible();
  await expect(dialog).toBeHidden();

  // 4. The founder (finance cannot manage styles): a new style in Men tops takes 6105 and saves; the form shows the hint.
  await switchTo(page, "Sujith");
  await page.goto("/stock/styles/new");
  await pick(page, "Department", "Apparel · Men · Men tops");
  await expect(main.getByLabel("HSN code")).toHaveValue("6105");
  await expect(main.getByText(/· 5% up to ₹2,500 a piece, else 18%/)).toBeVisible();
  await main.getByLabel("Style name").fill("Tax Tee");
  await main.getByLabel("Code", { exact: true }).fill("tax-tee");
  await main.getByLabel("MRP in rupees").fill("1999");
  await main.getByLabel("Cost in rupees").fill("800");
  await main.getByRole("button", { name: "M", exact: true }).click();
  await main.getByLabel("Colour name").fill("Navy");
  await main.getByLabel("Colour code").fill("nvy");
  await main.getByLabel("Fabric", { exact: true }).fill("Cotton");
  await pick(page, "Fit", "Regular");
  // 4a. HSN 6111 is not in the tax master: refused.
  await main.getByLabel("HSN code").fill("6111");
  await main.getByRole("button", { name: "Save style" }).click();
  await expect(main.getByText("HSN 6111 is not in the tax master. Add it in Tax master first.")).toBeVisible();
  await expect(page).toHaveURL(/\/stock\/styles\/new/);
  // 4b. With 6105 it saves.
  await main.getByLabel("HSN code").fill("6105");
  await main.getByRole("button", { name: "Save style" }).click();
  await expect(page).toHaveURL(/\/stock\/styles\/?$/);

  // 5. A store user sees the tax master read-only.
  await switchTo(page, "Priya Nair");
  await page.goto("/stock/styles/tax");
  await expect(heading).toBeVisible();
  await expect(main.getByText("Only finance and the founder can change the tax master.")).toBeVisible();
  await expect(main.getByRole("checkbox")).toHaveCount(0);
  for (const name of ["Add HSN code", "Move styles"]) await expect(main.getByRole("button", { name })).toHaveCount(0);
});
