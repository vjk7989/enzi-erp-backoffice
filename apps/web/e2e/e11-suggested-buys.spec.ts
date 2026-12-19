import { type Page } from "@playwright/test";
import { expect, pick, signInAs, test } from "./flow";
import { fillStable } from "./money";

// E11.8: Suggested buys end to end as the sourcing user, and the read-only view for a user without po.raise.

const LIST = "/buying/suggested-buys";
const CODES = ["FAB-JER-EMB", "FAB-TRY-CHA", "LBL-WOV-MAIN", "PKG-POLY-M", "GAR-PACE-TEE"];

async function openList(page: Page) {
  await page.goto(LIST);
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Suggested buys" })).toBeVisible();
}

const rowOf = (page: Page, code: string) => page.getByRole("main").getByRole("row").filter({ hasText: code });

test("Aditi: 5 seeded lines → qty change needs a reason → 3 lines, 2 suppliers → 2 draft POs with the reason in notes → lines gone", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await openList(page);

  // 1. The five seeded reorder lines.
  await expect(main.getByText("5 lines to buy.")).toBeVisible();
  for (const code of CODES) await expect(rowOf(page, code)).toHaveCount(1);

  // 2. A changed quantity without a reason is refused; with a reason it is accepted.
  await fillStable(main.getByLabel("Buy quantity for FAB-JER-EMB"), "1300");
  await main.getByRole("checkbox", { name: "Select FAB-JER-EMB for Bhiwandi warehouse" }).check();
  await main.getByRole("button", { name: "Create POs" }).click();
  await expect(main.getByText("Say why you changed FAB-JER-EMB.")).toBeVisible();
  await expect(main.getByText("Draft purchase orders:")).toBeHidden();
  await fillStable(main.getByLabel("Why change FAB-JER-EMB"), "Mill minimum run");

  // 3. Move French terry to Shree Textiles (reason given), so three lines go to two suppliers.
  await pick(page, main.getByRole("combobox", { name: "Supplier for FAB-TRY-CHA" }), "Shree Textiles Surat");
  await fillStable(main.getByLabel("Why change FAB-TRY-CHA"), "Shree quoted better");
  await main.getByRole("checkbox", { name: "Select FAB-TRY-CHA for Bhiwandi warehouse" }).check();
  await main.getByRole("checkbox", { name: "Select GAR-PACE-TEE for Bhiwandi warehouse" }).check();
  await main.getByRole("button", { name: "Create POs" }).click();

  const made = main.getByRole("status").filter({ hasText: "Draft purchase orders:" });
  await expect(made).toBeVisible();
  await expect(made.getByRole("link")).toHaveCount(2);
  const shree = made.getByRole("link", { name: /Shree Textiles Surat/ });
  await expect(shree).toHaveCount(1);
  await expect(made.getByRole("link", { name: /Kavya Apparels Tiruppur/ })).toHaveCount(1);

  // 4. The bought lines are gone; the other two stay.
  await expect(main.getByText("2 lines to buy.")).toBeVisible();
  for (const code of ["FAB-JER-EMB", "FAB-TRY-CHA", "GAR-PACE-TEE"]) await expect(rowOf(page, code)).toHaveCount(0);
  for (const code of ["LBL-WOV-MAIN", "PKG-POLY-M"]) await expect(rowOf(page, code)).toHaveCount(1);

  // The Shree draft carries both reasons in its notes.
  await shree.click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\//);
  await main.getByRole("link", { name: "Change this order" }).click();
  const notes = page.getByLabel("Notes for the supplier");
  await expect(notes).toHaveValue(/Changed from 1,340 to 1,300 kg: Mill minimum run\./);
  await expect(notes).toHaveValue(/Supplier changed from Fios do Douro to Shree Textiles Surat: Shree quoted better\./);
});

test("Aditi: raising a min above the position for a material with no line adds a line", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await openList(page);
  await expect(rowOf(page, "FAB-TWL-SAG")).toHaveCount(0);

  await page.goto(`${LIST}/levels`);
  await expect(main.getByRole("heading", { level: 1, name: "Reorder levels" })).toBeVisible();
  const edit = main.getByRole("button", { name: "Edit FAB-TWL-SAG at Bhiwandi warehouse" });
  const dialog = page.getByRole("dialog", { name: "Edit reorder level" });
  await expect(async () => {
    if (!(await dialog.isVisible())) await edit.click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await fillStable(dialog.getByLabel(/^Maximum/), "99000");
  await fillStable(dialog.getByLabel(/^Minimum/), "90000");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByRole("row").filter({ hasText: "FAB-TWL-SAG" })).toContainText("90,000");

  await openList(page);
  await expect(rowOf(page, "FAB-TWL-SAG")).toHaveCount(1);
  await expect(main.getByText("6 lines to buy.")).toBeVisible();
});

test("Kabir (designer) can open Suggested buys but sees no checkboxes", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Kabir Menon");
  await openList(page);
  await expect(main.getByText("You can view this but not raise purchase orders.")).toBeVisible();
  for (const code of CODES) await expect(rowOf(page, code)).toHaveCount(1);
  await expect(main.getByRole("checkbox")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Create POs" })).toHaveCount(0);
});
