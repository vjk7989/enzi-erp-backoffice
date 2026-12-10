import { currentStep, expect, localDate, pick, reload, signInAs, switchTo, test } from "./flow";

// Plan T1.9 (S1.9.1, S1.9.2), T1.10 (S1.10.1, S1.10.2), T1.5 S1.5.4 prefill `?fromQuote=`.
test("a requisition is approved, quoted by two suppliers, awarded to the cheapest and becomes a PO", async ({ page }) => {
  const main = page.getByRole("main");
  // The designer raises and submits a requisition.
  await signInAs(page, "Kabir Menon");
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
  await switchTo(page, "Sujith");
  await main.getByRole("button", { name: "Approve this requisition" }).click();
  await expect(currentStep(page)).toHaveText("Approved");
  await reload(page);
  await expect(currentStep(page)).toHaveText("Approved");

  // Sourcing asks two suppliers for quotes and sends the request.
  await switchTo(page, "Aditi Rao");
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

  // Per-line award (ADR-033): the cheapest valid quote is picked by default; Award creates the draft PO.
  await expect(table.getByRole("radio", { name: /^Award .* to Kavya Apparels Tiruppur$/ })).toBeChecked();
  await expect(table.getByRole("radio", { name: /^Award .* to Shree Textiles Surat$/ })).not.toBeChecked();
  await main.getByLabel("Why this supplier? (kept with the request and on each order)").fill("Cheapest, lead time is fine.");
  await main.getByLabel("Why not Shree Textiles Surat? (optional)").fill("₹15 a kilo dearer.");
  await main.getByRole("button", { name: "Award", exact: true }).click();
  await expect(page.getByText(/is awarded\. 1 draft purchase order is ready\./)).toBeVisible();
  const poLink = main.getByRole("link", { name: /^PO-IN-\d{6}$/ });
  await expect(poLink).toHaveCount(1);
  await expect(main.getByText(/^Awarded to Kavya Apparels Tiruppur\. Cheapest, lead time is fine\.$/)).toBeVisible();
  await expect(main.getByText("Shree Textiles Surat was not chosen: ₹15 a kilo dearer.")).toBeVisible();
  const poNumber = (await poLink.textContent())!.trim();

  await poLink.click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\?id=[^&]+$/);
  await reload(page);
  await expect(main.getByText(poNumber, { exact: true })).toBeVisible();
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/from Kavya Apparels Tiruppur/);
  await expect(currentStep(page)).toHaveText("Draft");
  await expect(main.getByRole("row", { name: /₹295.* 400 / })).toBeVisible();

  // The request reads awarded and the requisition reads converted, after a reload.
  await page.goto(rfqUrl);
  await expect(currentStep(page)).toHaveText("Awarded");
  await page.goto(reqUrl);
  await reload(page);
  await expect(currentStep(page)).toHaveText("Converted");
});

test("a split award on RFQ-000001 (one line to each of two suppliers) creates two draft POs", async ({ page }) => {
  // Seeded quotes hold until 30 June 2027; after that the radios are disabled and the split is not possible.
  test.skip(localDate() > "2027-06-30", "the seeded RFQ-000001 quotes have expired");
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/buying/quotes/compare?id=rfq-001");
  const table = main.getByRole("table");
  await table.getByRole("radio", { name: "Award French terry 280 gsm · Charcoal to Shree Textiles Surat" }).check();
  await table.getByRole("radio", { name: "Award French terry 280 gsm · Navy to Bursa Dokuma Mills" }).check();
  await main.getByLabel("Why this supplier? (kept with the request and on each order)").fill("Split for speed: Shree is local for Charcoal.");
  await main.getByRole("button", { name: "Award", exact: true }).click();
  await expect(page.getByText(/is awarded\. 2 draft purchase orders are ready\./)).toBeVisible();

  await reload(page);
  await expect(main.getByText(/^Awarded line by line to (Shree Textiles Surat and Bursa Dokuma Mills|Bursa Dokuma Mills and Shree Textiles Surat)\./)).toBeVisible();
  const links = main.getByRole("link", { name: /^PO-IN-\d{6}$/ });
  await expect(links).toHaveCount(2);
  const hrefs = await links.evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  const suppliers: string[] = [];
  for (const href of hrefs) {
    await page.goto(href);
    await expect(currentStep(page)).toHaveText("Draft");
    suppliers.push((await main.getByRole("heading", { level: 1 }).textContent())!);
  }
  expect(suppliers.some((h) => h.endsWith("from Shree Textiles Surat") && h.includes("Charcoal"))).toBe(true);
  expect(suppliers.some((h) => h.endsWith("from Bursa Dokuma Mills") && h.includes("Navy"))).toBe(true);
});
