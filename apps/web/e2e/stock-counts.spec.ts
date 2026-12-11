import { type Page } from "@playwright/test";
import { expect, pick, reload, signInAs, switchTo, test } from "./flow";

// Plan Phase 2 S2.2.3 / S2.4.1 (ADR-032 addendum 4): blind counting from a frozen snapshot; approve posts count-corrections;
// reject-and-recount makes a child count of only the rejected lines and posts nothing; adjustments are head office only.

const countUrl = (id: string) => `/stock/counts/view?id=${id}`;

/** Ready pieces per SKU at a place, read from the overview's "Where it is" table (the count sheet itself is blind). */
async function readyAt(page: Page, place: string): Promise<Map<string, number>> {
  const main = page.getByRole("main");
  await page.goto("/stock");
  const tab = main.getByRole("tab", { name: "Where it is" });
  await expect(async () => {
    if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass();
  await pick(page, "Place", place);
  await pick(page, "State", "Ready");
  await pick(page, main.getByRole("combobox", { name: "Rows per page" }), "100");
  const rows = main.getByRole("table", { name: /lines$/ }).getByRole("row");
  await expect(rows.nth(1)).toBeVisible();
  const out = new Map<string, number>();
  for (const cells of await rows.all()) {
    const texts = await cells.getByRole("cell").allTextContents();
    if (texts.length === 4) out.set(texts[0].trim(), Number(texts[3]));
  }
  return out;
}

test("Priya counts Bandra blind with one difference; Sujith reviews (Unmatched, −1) and approves; the SKU history shows the count-correction", async ({ page }) => {
  const main = page.getByRole("main");

  await signInAs(page, "Priya Nair");
  // Bandra's ready history of Ember M before the count, to see the approval add exactly one movement.
  const bandraEmberM = "/stock/sku/view?id=sku-pace-tee-ember-m&place=loc-store-bandra&state=ready";
  const history = main.getByRole("table", { name: /movements, newest first$/ });
  await page.goto(bandraEmberM);
  await expect(history).toHaveAccessibleName(/^\d+ movements, newest first$/);
  const historyBefore = Number((await history.locator("caption").textContent())!.match(/^\d+/)![0]);
  const expected = await readyAt(page, "Mumbai Bandra store");
  expect(expected.get("Pace Tee · Ember · M")).toBe(3);
  expect(expected.size).toBeGreaterThan(25); // more than one page of the review table

  await page.goto(countUrl("cnt-seed-1"));
  await expect(main.getByRole("heading", { level: 1, name: "CNT-000001" })).toBeVisible();
  await expect(main.getByText("Not started yet.")).toBeVisible();
  await main.getByRole("button", { name: "Start counting" }).click();
  await expect(main.getByRole("button", { name: "Submit count" })).toBeVisible();

  // Blind: inputs only, no expected quantities anywhere on the sheet.
  const inputs = main.getByRole("spinbutton", { name: /^Counted / });
  await expect(inputs).toHaveCount(expected.size);
  await expect(main.getByText("Expected", { exact: true })).toHaveCount(0);
  await expect(main.getByRole("columnheader")).toHaveCount(0);
  for (const input of await inputs.all()) await expect(input).toHaveValue("");

  // Submitting with a line still blank is refused.
  await main.getByRole("button", { name: "Submit count" }).click();
  await expect(main.getByRole("button", { name: "Submit count" })).toBeVisible();

  for (const [sku, qty] of expected) await main.getByRole("spinbutton", { name: `Counted ${sku}`, exact: true }).fill(String(sku === "Pace Tee · Ember · M" ? qty - 1 : qty));
  await main.getByRole("button", { name: "Submit count" }).click();
  await expect(main.getByRole("button", { name: "Submit count" })).toHaveCount(0);
  await expect(main.getByText("Submitted", { exact: true }).first()).toBeVisible();
  // The store cannot approve.
  await expect(main.getByRole("button", { name: "Approve count" })).toHaveCount(0);

  // Sujith sees the difference on Today, then reviews it.
  await switchTo(page, "Sujith");
  await page.goto("/today");
  await expect(main.getByText("Stock difference at count CNT-000001: 1 piece", { exact: true })).toBeVisible();
  await page.goto(countUrl("cnt-seed-1"));
  await expect(main.getByText("1 pieces", { exact: true })).toBeVisible(); // Details → Difference
  const review = main.getByRole("table", { name: `${expected.size} lines` });
  await pick(page, main.getByRole("combobox", { name: "Rows per page" }), "100");
  await expect(review.getByRole("columnheader", { name: "Expected" })).toBeVisible();
  await expect(review.getByText("Unmatched", { exact: true })).toHaveCount(1);
  await expect(review.getByText("Matched", { exact: true })).toHaveCount(expected.size - 1);
  const wrong = review.getByRole("row").filter({ hasText: "Unmatched" });
  await expect(wrong).toContainText("Pace Tee · Ember · M");
  await expect(wrong).toContainText("-1");
  await expect(wrong.getByRole("checkbox", { name: "Recount Pace Tee · Ember · M" })).toBeChecked();

  await main.getByRole("button", { name: "Start review" }).click();
  await expect(main.getByText("Review", { exact: true }).first()).toBeVisible();
  await main.getByRole("button", { name: "Approve count" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("1 line differs. Each one posts a stock correction to the ledger.");
  await confirm.getByRole("button", { name: "Approve and post" }).click();
  await expect(main.getByText("Approved", { exact: true }).first()).toBeVisible();
  await expect(main.getByRole("button", { name: "Approve count" })).toHaveCount(0);
  await reload(page);
  await expect(main.getByText("Approved", { exact: true }).first()).toBeVisible();

  // The ledger has one count-correction of −1 at Bandra, and the Today item is gone.
  await page.goto(bandraEmberM);
  await expect(history).toHaveAccessibleName(`${historyBefore + 1} movements, newest first`);
  const correction = history.getByRole("row").nth(1);
  await expect(correction.getByRole("cell").nth(0)).toHaveText("Count correction");
  await expect(correction.getByRole("cell").nth(1)).toHaveText("-1");
  await expect(correction.getByRole("cell").nth(3)).toHaveText("Mumbai Bandra store");
  // The ref is the count's number, linked to the count.
  await expect(correction.getByRole("cell").nth(7)).toHaveText("CNT-000001");
  await expect(correction.getByRole("link", { name: "CNT-000001" })).toHaveAttribute("href", /\/stock\/counts\/view\/?\?id=cnt-seed-1$/);
  // Matched lines post nothing: another Bandra SKU has no correction.
  await page.goto("/stock/sku/view?id=sku-pace-tee-ember-s&place=loc-store-bandra");
  await expect(main.getByRole("cell", { name: "Count correction" })).toHaveCount(0);
  await page.goto("/today");
  await expect(main.getByText(/^Stock difference at count CNT-000001/)).toHaveCount(0);
});

test("reject and recount on CNT-000002: the child count has only the ticked line and nothing is posted", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  await page.goto(countUrl("cnt-seed-2"));
  await expect(main.getByRole("heading", { level: 1, name: "CNT-000002" })).toBeVisible();
  await pick(page, main.getByRole("combobox", { name: "Rows per page" }), "100");

  // Two lines differ; both are ticked for the recount at first. Untick Navy XL.
  const navyM = main.getByRole("checkbox", { name: "Recount Base Layer · Navy · M" });
  const navyXL = main.getByRole("checkbox", { name: "Recount Base Layer · Navy · XL" });
  await expect(main.getByRole("checkbox", { name: /^Recount / })).toHaveCount(2);
  await expect(navyM).toBeChecked();
  await expect(navyXL).toBeChecked();
  await navyXL.uncheck();
  // With nothing ticked, reject is off.
  await navyM.uncheck();
  await expect(main.getByRole("button", { name: "Reject and recount" })).toBeDisabled();
  await navyM.check();
  await main.getByRole("button", { name: "Reject and recount" }).click();
  await expect(main.getByText("Recount requested", { exact: true }).first()).toBeVisible();
  await expect(main.getByRole("button", { name: "Approve count" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Reject and recount" })).toHaveCount(0);

  // The child: CNT-000004, linked both ways, planned, only the Navy M line.
  const child = main.getByRole("link", { name: "CNT-000004" });
  await expect(child).toBeVisible();
  await child.click();
  await expect(main.getByRole("heading", { level: 1, name: "CNT-000004" })).toBeVisible();
  await expect(main.getByRole("link", { name: "CNT-000002" })).toBeVisible();
  await expect(main.getByText("Planned", { exact: true }).first()).toBeVisible();
  await main.getByRole("button", { name: "Start counting" }).click();
  const inputs = main.getByRole("spinbutton", { name: /^Counted / });
  await expect(inputs).toHaveCount(1);
  await expect(inputs).toHaveAccessibleName("Counted Base Layer · Navy · M");

  // Nothing was posted for the rejected count.
  for (const size of ["m", "xl"]) {
    await page.goto(`/stock/sku/view?id=sku-base-layer-navy-${size}&place=loc-store-khan`);
    await expect(main.getByRole("table", { name: /movements, newest first$/ })).toBeVisible();
    await expect(main.getByRole("cell", { name: "Count correction" })).toHaveCount(0);
  }
});

test("Aditi posts a damaged −1 adjustment at Bandra; Rajesh has no New button and the form is read-only for him", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/stock/adjustments");
  await expect(main.getByRole("heading", { level: 1, name: "Adjustments" })).toBeVisible();
  await main.getByRole("link", { name: "New adjustment" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "New adjustment" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Reason" })).toHaveText("Damaged");

  // An empty line is refused.
  await main.getByRole("button", { name: "Post adjustment" }).click();
  await expect(main.getByRole("alert")).toContainText("Choose a SKU and a place on every line.");

  await pick(page, "SKU", "ENZ-SS27-PACE-TEE-EMBER-M");
  await pick(page, "Place", "Mumbai Bandra store");
  await main.getByLabel("Pieces (+ or -)").fill("-1");
  await main.getByLabel("Note").fill("Stain on the front");
  await main.getByRole("button", { name: "Post adjustment" }).click();
  await expect(page).toHaveURL(/\/stock\/adjustments\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/^ADJ-\d{6}$/);
  const adj = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  const adjId = new URL(page.url()).searchParams.get("id")!;

  await page.goto("/stock/sku/view?id=sku-pace-tee-ember-m&place=loc-store-bandra&state=ready");
  const history = main.getByRole("table", { name: /movements, newest first$/ });
  const newest = history.getByRole("row").nth(1);
  await expect(newest.getByRole("cell").nth(0)).toHaveText("Adjustment");
  await expect(newest.getByRole("cell").nth(1)).toHaveText("-1");
  await expect(newest.getByRole("cell").nth(7)).toHaveText(adj);
  await expect(newest.getByRole("link", { name: adj })).toHaveAttribute("href", new RegExp(`id=${adjId}$`));
  await expect(main.getByRole("table", { name: "Pieces per place and state" }).getByRole("row").filter({ hasText: "Mumbai Bandra store" }).getByRole("cell").first()).toHaveText("2");

  // Taking more than is there is refused and posts nothing.
  await page.goto("/stock/adjustments/new");
  await pick(page, "SKU", "ENZ-SS27-PACE-TEE-EMBER-M");
  await pick(page, "Place", "Mumbai Bandra store");
  await main.getByLabel("Pieces (+ or -)").fill("-3");
  await main.getByRole("button", { name: "Post adjustment" }).click();
  await expect(main.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/stock\/adjustments\/new/);

  await switchTo(page, "Rajesh Patil");
  await page.goto("/stock/adjustments");
  await expect(main.getByRole("heading", { level: 1, name: "Adjustments" })).toBeVisible();
  await expect(main.getByRole("link", { name: adj })).toBeVisible();
  await expect(main.getByRole("link", { name: "New adjustment" })).toHaveCount(0);
  await page.goto("/stock/adjustments/new");
  await expect(main.getByText("You can view this but not change it.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Post adjustment" })).toHaveCount(0);
});
