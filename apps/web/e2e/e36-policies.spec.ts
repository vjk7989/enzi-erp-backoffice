import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";

// Plan E36.4: a limit the founder changes on Settings > Policies takes effect on the screens that use it.

const WINDOW = "Customer returns accepted for (days)";
const BUFFER = "Pieces kept back from the website";

/** The seeded order ord-seed-26 was delivered on 28 Nov 2026 and has one jogger left to return: this is day 18. */
const DAY_18 = new Date("2026-12-16T10:00:00+05:30");
const RETURN_FORM = "/selling/customer-returns/new?order=ord-seed-26";

const policyRow = (page: Page, label: string) => page.getByRole("main").getByRole("row").filter({ hasText: label });

/** Opens a policy's dialog on the Policies page. */
async function editPolicy(page: Page, label: string) {
  await page.goto("/settings/policies");
  await page.getByRole("main").getByRole("button", { name: `Edit ${label}` }).click();
  return page.getByRole("dialog", { name: "Edit this policy" });
}

async function askForReturn(page: Page, days: number) {
  const main = page.getByRole("main");
  await page.goto(RETURN_FORM);
  await expect(main.getByText(`Returns are accepted for ${days} days after delivery.`)).toBeVisible();
  await main.getByLabel("Returning now").fill("1");
  await pick(page, "Reason", "Too small");
  await main.getByRole("button", { name: "Request return" }).click();
}

test("the return window: 20 days accepts a return on day 18, the default refuses it", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  await page.clock.install({ time: DAY_18 });
  await signInAs(page, "Sujith");

  let dialog = await editPolicy(page, WINDOW);
  await dialog.getByRole("textbox", { name: WINDOW }).fill("20");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(policyRow(page, WINDOW).getByRole("cell", { name: "Changed", exact: true })).toBeVisible();

  await switchTo(page, "Neha Kulkarni");
  await askForReturn(page, 20);
  await expect(page).toHaveURL(/\/selling\/customer-returns\/view\/?\?id=/);
  await expect(main.getByText("Requested", { exact: true }).first()).toBeVisible();

  await switchTo(page, "Sujith");
  dialog = await editPolicy(page, WINDOW);
  await dialog.getByRole("button", { name: "Use the default" }).click();
  await expect(dialog).toBeHidden();
  await expect(policyRow(page, WINDOW).getByRole("cell", { name: "Default", exact: true })).toBeVisible();

  await switchTo(page, "Neha Kulkarni");
  await askForReturn(page, 15);
  await expect(main.getByRole("alert")).toHaveText("Returns are accepted for 15 days after delivery.");
  await expect(page).toHaveURL(/\/selling\/customer-returns\/new\/?\?order=ord-seed-26$/);
});

test("the website buffer: a changed number shows on the stock overview and in what can be sold online", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  const dialog = await editPolicy(page, BUFFER);
  await dialog.getByRole("textbox", { name: BUFFER }).fill("1");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await page.goto("/stock");
  const tab = main.getByRole("tab", { name: "What can be sold" });
  // A click before hydration does nothing.
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass();
  const table = main.getByRole("table", { name: "Pieces that can be sold, per SKU and place" });
  await expect(table.getByRole("columnheader", { name: "Online (keeps 1 back)" })).toBeVisible();
  await main.getByRole("combobox", { name: "Rows per page" }).click();
  await page.getByRole("option", { name: "100" }).click();
  // Ember M at Bandra: 3 ready, 3 in store, 2 online (1 kept back; the default keeps 2 and sells 1).
  const bandraM = table.getByRole("row").filter({ has: page.getByRole("link", { name: "Pace Tee · Ember · M", exact: true }) }).filter({ hasText: "Mumbai Bandra store" });
  await expect(bandraM.getByRole("cell")).toHaveText(["Pace Tee · Ember · M", "Mumbai Bandra store", "3", "3", "2"]);
});

test("finance reads the policies and has no Edit button", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await page.goto("/settings/policies");
  await expect(main.getByRole("heading", { level: 1, name: "Policies" })).toBeVisible();
  await expect(policyRow(page, WINDOW)).toContainText("15");
  await expect(main.getByRole("button", { name: /^Edit/ })).toHaveCount(0);
});
