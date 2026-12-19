import { type Page } from "@playwright/test";
import { currentStep, expect, localDate, pick, signInAs, switchTo, test, viewRe } from "./flow";

// E12.5 (ADR-075, ADR-164..167): open-to-buy budgets, over-budget orders go to the founder, dated delegation, phone approval; four refusals.

const UNISEX = "SS27 · Unisex tops";
const MEN = "SS27 · Men tops";
const OVER = `Over budget: ${UNISEX} is over by ₹22,000 with this order, so the founder decides.`;

/** Fills a Shree jersey order of `qty` m at ₹500 with 5 % tax on `budget`, and returns the Budget meter text. */
async function fillOrder(page: Page, qty: number, purpose: string, budget: string) {
  const main = page.getByRole("main");
  await page.goto("/buying/purchase-orders/new");
  await pick(page, "Supplier", /^Shree Textiles Surat/);
  await pick(page, "Deliver to", "Bhiwandi warehouse");
  await page.getByLabel("What it is for").fill(purpose);
  await pick(page, "Budget", budget);
  await pick(page, "Material, line 1", /^FAB-JER-BON/);
  await page.getByLabel("Quantity, line 1").fill(String(qty));
  await page.getByLabel("Rate, line 1").fill("500");
  await page.getByLabel("Tax percent, line 1").fill("5");
  await page.getByLabel("Due date, line 1").fill(localDate(30));
  return main.getByRole("region", { name: "Budget" });
}

test("an over-budget order waits for the founder, who hands approvals to finance; finance approves on the phone; an order inside its budget goes straight out", async ({ page }) => {
  test.setTimeout(300_000);
  const main = page.getByRole("main");

  // 1. The founder opens Budgets and adds SS27 · Men tops.
  await signInAs(page, "Sujith");
  await page.goto("/buying/budgets");
  await expect(main.getByRole("heading", { level: 1, name: "Budgets" })).toBeVisible();
  await expect(main.getByRole("row").filter({ hasText: "Unisex tops" }).filter({ hasText: "SS27" }).first()).toContainText("89 %");
  await main.getByRole("button", { name: "New budget" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Season").fill("SS27");
  await pick(page, "Department", /^Men tops$/);
  await dialog.getByLabel("Budget in ₹, before GST").fill("300000");
  await dialog.getByRole("button", { name: "Add budget" }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByRole("row").filter({ hasText: /^SS27\s*Men tops/ })).toContainText("₹3,00,000");

  // 2. Sourcing raises 300 m × ₹500 on Unisex tops: ₹1,57,500 with tax is under the ₹2 lakh rule, but the budget is over by ₹22,000.
  await switchTo(page, "Aditi Rao");
  const meter = await fillOrder(page, 300, "E2E over the budget", UNISEX);
  await expect(meter).toContainText(`${UNISEX}: 89 % committed, this order +13 %, over by ₹22,000`);
  await main.getByRole("button", { name: "Save and send" }).click();
  await expect(page).toHaveURL(viewRe("purchase-orders"));
  await expect(main.getByText("Waiting for approval", { exact: true })).toBeVisible();
  await expect(currentStep(page)).toHaveText("Draft");
  await expect(main.getByText(OVER)).toBeVisible();
  await expect(main.getByText("Sent for approval (founder)")).toBeVisible();
  const poUrl = page.url();

  // 3. The founder hands approvals to finance from today to today + 6.
  await switchTo(page, "Sujith");
  await page.goto("/settings/approvals");
  const section = main.getByRole("region", { name: "Delegations" });
  await expect(section.getByText("Nobody approves for anyone else.")).toBeVisible();
  await section.getByRole("button", { name: "Delegate approvals" }).click();
  await pick(page, "Who is away", /^Sujith/);
  await pick(page, "Who approves for them", /^Farah Khan/);
  await dialog.getByLabel("First day").fill(localDate(0));
  await dialog.getByLabel("Last day").fill(localDate(6));
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(section).toContainText("Farah Khan approves for Sujith");
  await expect(section).toContainText("Active");

  // 4. Finance sees the Approvals tile, opens the card "for Sujith" and approves it on the phone.
  await switchTo(page, "Farah Khan");
  await page.goto("/m");
  await page.getByRole("link", { name: "Approvals" }).click();
  await expect(page).toHaveURL(/\/m\/approvals\/?$/);
  const card = page.getByRole("region").filter({ hasText: "E2E over the budget" });
  await expect(card).toContainText("Level 1 of 1 · Founder · for Sujith");
  await expect(card).toContainText(`${UNISEX}: 89 % committed, this order +13 %, over by ₹22,000`);
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(card).toHaveCount(0);

  // 5. The order is Sent, and its history says it was approved for the founder.
  await page.goto(poUrl);
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(main.getByText(/Approved at level 1 of 1 for Sujith/)).toBeVisible();
  await expect(main.getByText("Approved at level 1 of 1 for Sujith · Farah Khan")).toBeVisible();

  // 6. An order inside its budget goes straight out. Unisex tops is now over (the first order counts), so this one uses the new
  //    Men tops budget: ₹1,00,000 of ₹3,00,000.
  await switchTo(page, "Aditi Rao");
  const meter2 = await fillOrder(page, 200, "E2E inside the budget", MEN);
  await expect(meter2).toContainText(`${MEN}: 0 % committed, this order +33 %, 67 % left`);
  await main.getByRole("button", { name: "Save and send" }).click();
  await expect(page).toHaveURL(viewRe("purchase-orders"));
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(main.getByText("Waiting for approval", { exact: true })).toHaveCount(0);
});

test("Budgets and delegations refuse a duplicate budget, the same person, and a last day before the first", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");

  await page.goto("/buying/budgets");
  await main.getByRole("button", { name: "New budget" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Season").fill("ss27");
  await pick(page, "Department", /^Unisex tops$/);
  await dialog.getByLabel("Budget in ₹, before GST").fill("100000");
  await dialog.getByRole("button", { name: "Add budget" }).click();
  await expect(dialog.getByText("SS27 · Unisex tops already has a budget. Change that one instead.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await page.goto("/settings/approvals");
  const section = main.getByRole("region", { name: "Delegations" });
  await section.getByRole("button", { name: "Delegate approvals" }).click();
  await pick(page, "Who is away", /^Sujith/);
  await pick(page, "Who approves for them", /^Sujith/);
  await dialog.getByLabel("First day").fill(localDate(1));
  await dialog.getByLabel("Last day").fill(localDate(0));
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Pick someone else to approve for them.")).toBeVisible();
  await expect(dialog.getByText("The last day cannot be before the first day.")).toBeVisible();
  // `main` is aria-hidden behind the modal, so look past roles here: nothing was saved.
  await expect(page.getByText("Nobody approves for anyone else.")).toBeVisible();
});

test("sourcing sees Budgets read-only", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/buying/budgets");
  await expect(main.getByRole("heading", { level: 1, name: "Budgets" })).toBeVisible();
  await expect(main.getByText(/Only the founder sets budgets\./)).toBeVisible();
  await expect(main.getByRole("button", { name: "New budget" })).toHaveCount(0);
});
