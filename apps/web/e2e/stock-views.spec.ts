import { type Locator } from "@playwright/test";
import { expect, signInAs, test } from "./flow";

// Plan Phase 2 S2.2.1 / S2.4.1: the Stock overview (Lookbook, What can be sold), the SKU page ("Why N and not M" with
// clickable numbers that filter the history) and the area guard. Figures are the seed's (S2.1.3, Console p3).

/** Clicks a tab until it is selected: a click before hydration does nothing. */
async function openTab(tab: Locator) {
  await expect(async () => {
    if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass();
}

test("Lookbook: Pace Tee Ember shows 12/22/20/16/13/Out, and its panel shows ready by place with Hyderabad out", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  await page.goto("/stock");
  await expect(main.getByRole("heading", { level: 1, name: "Stock overview" })).toBeVisible();
  await expect(main.getByRole("tab", { name: "Lookbook" })).toHaveAttribute("aria-selected", "true");

  const card = main.getByRole("button", { name: "Pace Tee Ember", exact: true });
  await expect(card).toBeVisible();
  // Each size shows its ready pieces at warehouses and stores; XXL has none.
  const sizes = card.locator("span.flex.gap-3 > span");
  await expect(sizes).toHaveText(["XS12", "S22", "M20", "L16", "XL13", "XXLOut"]);
  // Place chips only for places holding ready pieces; the factory's 36 Singapore-owned M are not ready to sell.
  await expect(card).toContainText("Bhiwandi 52");
  await expect(card).toContainText("Mumbai 15");
  await expect(card).not.toContainText("Hyderabad");
  await expect(card).not.toContainText("Tiruppur");

  // The side panel opens on the first size with stock (XS).
  await expect(async () => {
    if (!(await page.getByRole("dialog").isVisible())) await card.click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
  }).toPass();
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("heading", { name: "Pace Tee · Ember" })).toBeVisible();
  await expect(panel.getByRole("radio", { name: "XS", exact: true })).toBeChecked();
  const byPlace = panel.locator("section").filter({ has: page.getByRole("heading", { name: "Ready to sell, by place" }) }).getByRole("listitem");
  await expect(byPlace).toHaveText([
    "Bhiwandi warehouse6",
    "Mumbai Bandra store3",
    "Delhi Khan Market store2",
    "Bengaluru Indiranagar store1",
    "Hyderabad Jubilee Hills storeOut",
  ]);
  const notReady = panel.locator("section").filter({ has: page.getByRole("heading", { name: "Not ready to sell yet" }) });
  await expect(notReady).toContainText("On the way 30");
  await expect(notReady).toContainText("Awaiting inspection 20");

  // Choosing XXL: out everywhere.
  await panel.getByRole("radio", { name: "XXL", exact: true }).click();
  await expect(byPlace.filter({ hasText: "Out" })).toHaveCount(5);
  await expect(panel.getByRole("link", { name: "Send to a store" })).toHaveAttribute("href", /\/stock\/transfers\/new\?sku=sku-pace-tee-ember-xxl$/);
});

test("What can be sold keeps the 2-piece online buffer; the SKU page explains why N and not M and its numbers filter the history", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/stock");
  await openTab(main.getByRole("tab", { name: "What can be sold" }));
  const table = main.getByRole("table", { name: "Pieces that can be sold, per SKU and place" });
  await expect(table.getByRole("columnheader", { name: "Online (keeps 2 back)" })).toBeVisible();
  await table.getByRole("columnheader", { name: "SKU" }).waitFor();
  // Ember M at Bandra: 3 ready, 3 in store, 1 online (2 kept back).
  await main.getByRole("combobox", { name: "Rows per page" }).click();
  await page.getByRole("option", { name: "100" }).click();
  const bandraM = table.getByRole("row").filter({ has: page.getByRole("link", { name: "Pace Tee · Ember · M", exact: true }) }).filter({ hasText: "Mumbai Bandra store" });
  await expect(bandraM.getByRole("cell")).toHaveText(["Pace Tee · Ember · M", "Mumbai Bandra store", "3", "3", "1"]);
  // A place with 2 or fewer ready sells nothing online (Bengaluru has 1).
  const indiraM = table.getByRole("row").filter({ has: page.getByRole("link", { name: "Pace Tee · Ember · M", exact: true }) }).filter({ hasText: "Bengaluru Indiranagar store" });
  await expect(indiraM.getByRole("cell")).toHaveText(["Pace Tee · Ember · M", "Bengaluru Indiranagar store", "1", "1", "0"]);
  // Hyderabad has no Pace Tee Ember M to sell, so it has no row.
  await expect(table.getByRole("row").filter({ has: page.getByRole("link", { name: "Pace Tee · Ember · M", exact: true }) }).filter({ hasText: "Hyderabad" })).toHaveCount(0);

  await bandraM.getByRole("link", { name: "Pace Tee · Ember · M" }).click();
  await expect(page).toHaveURL(/\/stock\/sku\/view\/?\?id=sku-pace-tee-ember-m$/);
  await expect(main.getByRole("heading", { level: 1, name: "Ember · M" })).toBeVisible();
  await expect(main.getByRole("heading", { level: 2, name: "Why 13 and not 146" })).toBeVisible();
  const why = main.getByRole("table", { name: "Pieces per place and state" });
  // A factory holds stock but is not a selling place: no buffer, nothing sellable.
  await expect(why.getByRole("rowheader", { name: "Kavya Apparels Tiruppur (not a selling place)" })).toBeVisible();
  const bhiwandi = why.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Bhiwandi warehouse" }) });
  await expect(bhiwandi.getByRole("cell")).toHaveText(["14", "0", "0", "40", "0", "0", "50", "2", "12"]);

  const history = main.getByRole("table", { name: /movements, newest first$/ });
  await expect(history).toHaveAccessibleName(/^\d+ movements, newest first$/);
  const total = Number((await history.locator("caption").textContent())!.match(/^\d+/)![0]);
  expect(total).toBeGreaterThan(1);
  // Rows of the full history at one place and state (it fits one page when below 25).
  const matching = async (place: string, state: string) => {
    let n = 0;
    for (const row of await history.getByRole("row").all()) {
      const cells = await row.getByRole("cell").allTextContents();
      if (cells[2] === state && cells[3] === place) n += 1;
    }
    return n;
  };
  expect(total).toBeLessThanOrEqual(25);
  const awaitingAtBhiwandi = await matching("Bhiwandi warehouse", "Awaiting inspection");
  const readyAtBandra = await matching("Mumbai Bandra store", "Ready");
  expect(awaitingAtBhiwandi).toBeGreaterThanOrEqual(1);
  expect(readyAtBandra).toBeGreaterThanOrEqual(1);

  // The 40 awaiting inspection at Bhiwandi: only that place and state.
  await bhiwandi.getByRole("link", { name: "40", exact: true }).click();
  await expect(page).toHaveURL(/[?&]place=loc-bhiwandi/);
  await expect(page).toHaveURL(/[?&]state=awaiting-inspection/);
  await expect(main.getByText("Showing Bhiwandi warehouse, awaiting inspection.")).toBeVisible();
  await expect(history).toHaveAccessibleName(`${awaitingAtBhiwandi} movements, newest first`);
  await expect(history.getByRole("row").filter({ hasText: "+40" }).getByRole("cell")).toHaveText(["Opening", "+40", "Awaiting inspection", "Bhiwandi warehouse", "", "", "ENZI India", "", "Seed", /./]);

  // Sellable at Bandra links to its ready movements.
  await main.getByRole("link", { name: "Show everything" }).click();
  await expect(history).toHaveAccessibleName(`${total} movements, newest first`);
  const bandra = why.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Mumbai Bandra store" }) });
  await bandra.getByRole("cell").last().getByRole("link", { name: "1", exact: true }).click();
  await expect(main.getByText("Showing Mumbai Bandra store, ready.")).toBeVisible();
  await expect(history).toHaveAccessibleName(`${readyAtBandra} movements, newest first`);
  // Only Bandra ready movements remain, including the +3 opening.
  for (const row of (await history.getByRole("row").all()).slice(1)) {
    await expect(row.getByRole("cell").nth(2)).toHaveText("Ready");
    await expect(row.getByRole("cell").nth(3)).toHaveText("Mumbai Bandra store");
  }
  await expect(history.getByRole("row").filter({ hasText: "+3" }).filter({ hasText: "Opening" })).not.toHaveCount(0);
  // A zero is plain text, not a link.
  await expect(bandra.getByRole("cell").nth(1)).toHaveText("0");
  await expect(bandra.getByRole("cell").nth(1).getByRole("link")).toHaveCount(0);
});

test("an unknown SKU id shows 'We could not find this SKU.'", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  await page.goto("/stock/sku/view?id=sku-nope-nope-m");
  await expect(main.getByText("We could not find this SKU.")).toBeVisible();
  await expect(main.getByRole("link", { name: "Back to stock" })).toBeVisible();
});

test("a designer is refused at /stock and its sub-pages, and has no Stock link", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Kabir Menon");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Stock/ })).toHaveCount(0);
  await page.goto("/stock");
  await expect(main.getByText("You don't have access to Stock.")).toBeVisible();
  await expect(main.getByRole("tab", { name: "Lookbook" })).toHaveCount(0);
  await page.goto("/stock/sku/view?id=sku-pace-tee-ember-m");
  await expect(main.getByText("You don't have access to Stock.")).toBeVisible();
  await expect(main.getByRole("heading", { name: /^Why / })).toHaveCount(0);
});
