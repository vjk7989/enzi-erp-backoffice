import { currentStep, expect, localDate, pick, reload, test, useConsoleAs } from "./flow";

// Plan T1.5 (S1.5.3, S1.5.4), T1.6, T1.13: raise PO → send → confirm → in production → shipped → receive short → credit note.
test("a new PO goes from sent to partly received, and a credit note is raised for the short quantity", async ({ page }) => {
  await page.goto("/today");
  await useConsoleAs(page, "Aditi Rao");

  // Raise and send.
  await page.goto("/buying/purchase-orders/new");
  await pick(page, "Supplier", /^Shree Textiles Surat/);
  await pick(page, "Deliver to", "Bhiwandi warehouse");
  await page.getByLabel("What it is for").fill("E2E lifecycle run");
  await pick(page, "Material, line 1", /^FAB-JER-BON/);
  await page.getByLabel("Quantity, line 1").fill("500");
  await page.getByLabel("Rate, line 1").fill("300");
  await page.getByLabel("Due date, line 1").fill(localDate(30));
  await page.getByRole("button", { name: "Save and send" }).click();

  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\?id=[^&]+$/);
  const poUrl = page.url();
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Single jersey 180 gsm in Bone from Shree Textiles Surat" })).toBeVisible();
  const number = (await main.getByText(/^PO-IN-\d{6}$/).textContent())!.trim();
  await expect(currentStep(page)).toHaveText("Sent");

  // Supplier side moves it along.
  await main.getByRole("button", { name: "Mark confirmed" }).click();
  await expect(currentStep(page)).toHaveText("Confirmed");
  await expect(main.getByRole("button", { name: "Mark in production" })).toBeVisible();
  await main.getByRole("button", { name: "Mark in production" }).click();
  await expect(currentStep(page)).toHaveText("In production");
  await expect(main.getByRole("button", { name: "Mark shipped" })).toBeVisible();
  await main.getByRole("button", { name: "Mark shipped" }).click();
  await expect(currentStep(page)).toHaveText("Shipped");

  await reload(page);
  await expect(main.getByText(number, { exact: true })).toBeVisible();
  await expect(currentStep(page)).toHaveText("Shipped");
  await expect(main.getByRole("link", { name: "Record a delivery" })).toBeVisible();

  // Warehouse records a delivery 80 kg short and posts it.
  await useConsoleAs(page, "Rajesh Patil");
  await main.getByRole("link", { name: "Record a delivery" }).click();
  await expect(page).toHaveURL(/\/buying\/receipts\/new\?po=/);
  await page.getByLabel("Quantity received, line 1").fill("420");
  await page.getByRole("button", { name: "Post this receipt" }).click();
  await expect(page).toHaveURL(/\/buying\/receipts\/view\?id=[^&]+$/);

  await page.goto(poUrl);
  await reload(page);
  await expect(currentStep(page)).toHaveText("Partly received");
  await expect(main.getByRole("heading", { level: 2, name: "80 kg did not arrive" })).toBeVisible();
  await expect(main.getByRole("row", { name: /500 kg 420 kg/ })).toBeVisible();

  // Sourcing asks for a credit note: the returns form opens prefilled with the short line.
  await useConsoleAs(page, "Aditi Rao");
  await main.getByRole("link", { name: "Ask for a credit note" }).click();
  await expect(page).toHaveURL(/\/buying\/returns\/new\?po=.+&kind=short/);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(`New credit note request for ${number}`);
  await expect(main.getByRole("combobox", { name: "What are you raising?" })).toHaveText("Credit note request");
  await expect(main.getByLabel(/^Quantity for /)).toHaveValue("80");
  await main.getByLabel("Why is this being raised?").fill("80 kg short on the first delivery.");
  await main.getByRole("button", { name: /^Raise / }).click();
  await expect(page).toHaveURL(/\/buying\/returns\/view\?id=[^&]+$/);

  await page.goto("/buying/returns");
  await reload(page);
  await expect(main.getByRole("row").filter({ hasText: number })).toHaveCount(1);
  await expect(main.getByRole("row").filter({ hasText: number })).toContainText(/credit/i);

  await page.goto(poUrl);
  await expect(main.getByText(number, { exact: true })).toBeVisible();
  await expect(currentStep(page)).toHaveText("Partly received");
});
