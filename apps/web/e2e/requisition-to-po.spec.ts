import { currentStep, expect, localDate, pick, reload, test, useConsoleAs } from "./flow";

// Plan T1.9 (S1.9.1, S1.9.2), T1.10 (S1.10.1, S1.10.2), T1.5 S1.5.4 prefill `?fromQuote=`.
test("a requisition is approved, quoted by two suppliers, awarded to the cheapest and becomes a PO", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("/today");

  // The designer raises and submits a requisition.
  await useConsoleAs(page, "Kabir Menon");
  await page.goto("/buying/requisitions/new");
  await pick(page, "Item 1", "Single jersey 180 gsm · Sage"); // first, so the form is hydrated before typing
  await main.getByLabel("What is this for?").fill("E2E sage jersey restock");
  await main.getByLabel("Needed by").fill(localDate(40));
  await main.getByLabel("Quantity", { exact: true }).fill("400");
  await main.getByRole("button", { name: "Send to sourcing for approval" }).click();
  await expect(page).toHaveURL(/\/buying\/requisitions\/view\?id=[^&]+$/);
  const reqUrl = page.url();
  await expect(currentStep(page)).toHaveText("Submitted");
  const reqNumber = (await main.getByText(/^REQ-\d{6}$/).first().textContent())!.trim();

  // The founder approves it.
  await useConsoleAs(page, "Sujith");
  await main.getByRole("button", { name: "Approve this requisition" }).click();
  await expect(currentStep(page)).toHaveText("Approved");
  await reload(page);
  await expect(currentStep(page)).toHaveText("Approved");

  // Sourcing asks two suppliers for quotes and sends the request.
  await useConsoleAs(page, "Aditi Rao");
  await main.getByRole("link", { name: "Ask suppliers for quotes" }).click();
  await expect(page).toHaveURL(/\/buying\/quotes\/new\?fromRequisition=/);
  await expect(main.getByText(`Filled in from ${reqNumber}.`, { exact: false })).toBeVisible();
  await main.getByLabel("Answer by").fill(localDate(7));
  await main.getByRole("checkbox", { name: /^Shree Textiles Surat/ }).check();
  await main.getByRole("checkbox", { name: /^Kavya Apparels Tiruppur/ }).check();
  await main.getByRole("button", { name: "Send to the chosen suppliers" }).click();
  await expect(page).toHaveURL(/\/buying\/quotes\/view\?id=[^&]+$/);
  const rfqUrl = page.url();
  await expect(currentStep(page)).toHaveText("Sent");

  // Two quotes come in.
  const record = async (supplier: string, rate: string, lead: string) => {
    await main.getByRole("button", { name: "Record a quote" }).click();
    const dialog = page.getByRole("dialog", { name: "Record a supplier's quote" });
    await pick(page, dialog.getByRole("combobox", { name: "Who sent it?" }), supplier);
    await dialog.getByLabel(/rate per .* in INR/).fill(rate);
    await dialog.getByLabel("Lead time in days").fill(lead);
    await dialog.getByLabel("Prices hold until").fill(localDate(30));
    await dialog.getByRole("button", { name: "Save this quote" }).click();
    await expect(dialog).toBeHidden();
  };
  await record("Shree Textiles Surat", "310", "14");
  await record("Kavya Apparels Tiruppur", "295", "21");

  await reload(page);
  await expect(main.getByRole("link", { name: "Compare the quotes" })).toBeVisible();

  // Compare: the cheapest is marked.
  await main.getByRole("link", { name: "Compare the quotes" }).click();
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/Kavya Apparels Tiruppur is the cheapest overall/);
  const table = main.getByRole("table");
  await expect(table.getByText("Lowest on this line")).toHaveCount(1);
  await expect(table.getByText("Lowest total")).toHaveCount(1);
  await expect(table.getByRole("cell").filter({ hasText: "Lowest on this line" })).toContainText("₹295");

  // Award to Kavya: the PO form opens prefilled from the quote.
  await main.getByLabel("Why this supplier? (kept with the request)").fill("Cheapest, lead time is fine.");
  await main.getByRole("button", { name: "Award to Kavya Apparels Tiruppur" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Award to Kavya Apparels Tiruppur" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/new\?fromQuote=/);
  await expect(main.getByRole("combobox", { name: "Supplier" })).toHaveText(/Kavya Apparels Tiruppur/);
  await expect(main.getByRole("combobox", { name: "Material, line 1" })).toHaveText(/FAB-JER-SAG/);
  await expect(main.getByLabel("Quantity, line 1")).toHaveValue("400");
  await expect(main.getByLabel("Rate, line 1")).toHaveValue("295");

  if ((await main.getByRole("combobox", { name: "Deliver to" }).textContent())?.includes("Choose")) {
    await pick(page, "Deliver to", "Kavya Apparels Tiruppur");
  }
  await main.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\?id=[^&]+$/);
  await reload(page);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/from Kavya Apparels Tiruppur/);
  await expect(main.getByRole("row", { name: /₹295/ })).toBeVisible();

  // The request reads awarded and the requisition reads converted, after a reload.
  await page.goto(rfqUrl);
  await expect(currentStep(page)).toHaveText("Awarded");
  await page.goto(reqUrl);
  await reload(page);
  await expect(currentStep(page)).toHaveText("Converted");
});
