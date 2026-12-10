import { expect, localDate, pick, signInAs, test, viewRe } from "./flow";

// Runs only under playwright.pages.config.ts (`pnpm e2e:pages`) against the static export served at
// /enzi-erp-backoffice/. Paths here are relative (no leading slash) so they stay under the base path.

test("static export: sign in, open a seeded PO from the list, and reload a record created in this session", async ({ page }) => {
  const main = page.getByRole("main");

  // The site root hops to Today, which sends a signed-out visitor to sign-in, all inside the base path.
  await page.goto("./");
  await expect(page).toHaveURL(/\/enzi-erp-backoffice\/sign-in\/?$/);
  await signInAs(page, "Aditi Rao");
  await expect(page).toHaveURL(/\/enzi-erp-backoffice\/today\/?$/);

  // A seeded PO, opened from the list.
  const sidebar = page.getByRole("navigation", { name: "Main" });
  await sidebar.getByRole("link", { name: "Buying" }).click();
  // Let the overview finish before the next click (see the report: a second navigation started while the first is
  // still loading sometimes left an empty page on the static export).
  await expect(main.getByRole("region", { name: "Where the orders are" })).toBeVisible();
  await sidebar.getByRole("link", { name: "Purchase orders" }).click();
  await expect(page).toHaveURL(/\/enzi-erp-backoffice\/buying\/purchase-orders\/?(\?.*)?$/);
  await page.getByRole("searchbox", { name: "Search purchase orders" }).fill("PO-IN-000212");
  await page.getByRole("cell", { name: "PO-IN-000212" }).click();
  await expect(page).toHaveURL(/\/enzi-erp-backoffice\/buying\/purchase-orders\/view\/?\?id=po-in-000212$/);
  await expect(main.getByRole("heading", { level: 1, name: "Single jersey 180 gsm in Ember from Shree Textiles Surat" })).toBeVisible();
  const seededResponse = await page.reload();
  expect(seededResponse?.status()).toBe(200);
  await expect(main.getByRole("heading", { level: 1, name: "Single jersey 180 gsm in Ember from Shree Textiles Surat" })).toBeVisible();

  // A record that exists only in this browser: its view page must load from the static site, also on reload.
  await page.goto("buying/requisitions/new/");
  await pick(page, "Item 1", "Single jersey 180 gsm · Sage");
  await main.getByLabel("What is this for?").fill("Pages smoke requisition");
  await main.getByLabel("Needed by").fill(localDate(30));
  await main.getByLabel("Quantity", { exact: true }).fill("50");
  await main.getByRole("button", { name: "Send to sourcing for approval" }).click();
  await expect(page).toHaveURL(viewRe("requisitions"));
  await expect(page).toHaveURL(/\/enzi-erp-backoffice\//);
  const number = (await main.getByText(/^REQ-\d{6}$/).first().textContent())!.trim();
  const createdUrl = page.url();

  const createdResponse = await page.reload();
  expect(createdResponse?.status()).toBe(200);
  await expect(main.getByText(number).first()).toBeVisible();
  await expect(main.getByText("Pages smoke requisition").first()).toBeVisible();

  // And straight from the address bar.
  await page.goto("today/");
  const direct = await page.goto(createdUrl);
  expect(direct?.status()).toBe(200);
  await expect(main.getByText(number).first()).toBeVisible();
});

test("static export: the Buying overview's pipeline tiles stay under the base path", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("sign-in/");
  await signInAs(page, "Aditi Rao");
  await page.goto("buying/");
  const pipeline = main.getByRole("region", { name: "Where the orders are" });
  await expect(pipeline.getByRole("link", { name: /^Requisitions/ })).toHaveAttribute("href", /^\/enzi-erp-backoffice\/buying\/requisitions\/?$/);
  await pipeline.getByRole("link", { name: /^Requisitions/ }).click();
  await expect(page).toHaveURL(/\/enzi-erp-backoffice\/buying\/requisitions\/?$/);
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
});
