import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";

// E28.3: sizes on a suggested garment buy, then the store split of a posted garment receipt, with sold-out days left out.

const SIZES_1563 = "Sizes by sales, sold-out days left out: XS 48, S 321, M 462, L 444, XL 115, XXL 173.";
const main = (page: Page) => page.getByRole("main");
const rowOf = (page: Page, text: string | RegExp) => main(page).getByRole("row").filter({ hasText: text });
const transferCount = async (page: Page) => {
  await page.goto("/stock/transfers");
  const caption = main(page).getByRole("table").first().locator("caption");
  await expect(caption).toHaveText(/^\d+ of [1-9]\d* transfers$/);
  return Number(/of (\d+) transfers/.exec((await caption.textContent())!)![1]);
};

test("sourcing buys by size; the warehouse splits GRN-000019 to stores best seller first", async ({ page }) => {
  test.setTimeout(240_000);
  await page.clock.install({ time: new Date("2026-12-19T10:00:00+05:30") });

  // 1. Suggested buys shows the size split and the draft PO carries it.
  await signInAs(page, "Aditi Rao");
  await page.goto("/buying/suggested-buys");
  await expect(main(page).getByRole("heading", { level: 1, name: "Suggested buys" })).toBeVisible();
  await expect(rowOf(page, "GAR-PACE-TEE").getByText(SIZES_1563)).toBeVisible();
  await main(page).getByRole("checkbox", { name: "Select GAR-PACE-TEE for Bhiwandi warehouse" }).check();
  await main(page).getByRole("button", { name: "Create POs" }).click();
  const made = main(page).getByRole("status").filter({ hasText: "Draft purchase orders:" });
  await made.getByRole("link", { name: /Kavya Apparels Tiruppur/ }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\//);
  await main(page).getByRole("link", { name: "Change this order" }).click();
  await expect(page.getByLabel("Notes for the supplier")).toHaveValue(new RegExp(SIZES_1563.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  // 2. The warehouse opens the split from the overview.
  await switchTo(page, "Rajesh Patil");
  const before = await transferCount(page);
  await page.goto("/warehouse");
  await main(page).getByRole("link", { name: "Split a receipt to stores" }).click();
  await expect(main(page).getByRole("heading", { level: 1, name: "Store split" })).toBeVisible();
  await pick(page, main(page).getByRole("combobox", { name: "Receipt" }), /^GRN-000019/);
  await expect(main(page).getByText("GRN-000019 · 400 pieces received. 52 go to 4 stores; the rest stay at Bhiwandi warehouse.")).toBeVisible();
  await expect(rowOf(page, /Jubilee/).filter({ hasText: "Ember · L" }).getByText(/Gets 6: faster stores came first\./)).toBeVisible();
  await expect(rowOf(page, /Khan/).filter({ hasText: "Ember · L" }).getByText(/Gets none: faster stores took the 11 pieces\./)).toBeVisible();

  // 3. XXL has nothing ready, so its rows cannot be ticked.
  const xxl = main(page).getByRole("checkbox", { name: /^Select .*XXL for / });
  await expect(xxl).toHaveCount(4);
  for (const box of await xxl.all()) await expect(box).toBeDisabled();
  await expect(rowOf(page, /Bandra/).filter({ hasText: "XXL" }).getByText(/Gets none: nothing of this size is ready to send\./)).toBeVisible();

  // 4. Create transfers.
  await main(page).getByRole("button", { name: "Create transfers" }).click();
  await expect(main(page).getByText("Requested from GRN-000019:")).toBeVisible();
  await expect(main(page).getByRole("status").getByRole("link")).toHaveCount(4);
  await expect(main(page).getByText("GRN-000019 · 400 pieces received. Nothing goes to stores right now; the pieces stay at Bhiwandi warehouse.")).toBeVisible();
  expect(await transferCount(page)).toBe(before + 4);
});

test("GRN-000018 shows M awaiting inspection, and a QC user sees the split without ticks or a button", async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date("2026-12-19T10:00:00+05:30") });
  await signInAs(page, "Meera Iyer");
  await page.goto("/warehouse/store-split");
  await expect(main(page).getByRole("heading", { level: 1, name: "Store split" })).toBeVisible();
  await expect(main(page).getByText("You can view this but not ask for stock to be sent.")).toBeVisible();
  await pick(page, main(page).getByRole("combobox", { name: "Receipt" }), /^GRN-000018/);
  const sizeM = main(page).getByRole("table", { name: "By size" }).getByRole("row").filter({ has: page.getByRole("cell", { name: "M", exact: true }) });
  await expect(sizeM.getByRole("cell").nth(3)).toHaveText("80");
  await expect(main(page).getByRole("checkbox")).toHaveCount(0);
  await expect(main(page).getByRole("button", { name: "Create transfers" })).toHaveCount(0);
});
