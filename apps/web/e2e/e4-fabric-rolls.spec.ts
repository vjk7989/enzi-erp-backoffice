import { currentStep, expect, pick, signInAs, switchTo, test, viewUrl } from "./flow";

// E4.4 (ADR-135..): fabric rolls from the receipt to the work order. Three rolls of Ember jersey arrive on PO-IN-000218,
// QC passes two and holds one, then the warehouse issues rolls to work order PO-IN-000222. Only passed rolls are offered,
// a roll cannot give more than it has left, and the 5% cap counts roll and loose quantities together. Jersey is received in
// metres and kept in kilos at 4.6 m a kilo: each 100 m roll is 21.739 kg, the line 65.217 kg. Refusals (AC 6): rolls that
// do not add up to the line, roll 02 not offered, 10 kg from roll 03, and a store user who sees the rolls read-only.

test("rolls: receive, pass and hold, then issue whole and part rolls to a work order", async ({ page }) => {
  test.setTimeout(300_000);
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");
  const components = main.getByLabel("Materials supplied by ENZI", { exact: true });
  const jerseyQty = dialog.getByLabel(/^Single jersey 180 gsm in Ember \(to issue /);
  const issue = dialog.getByRole("button", { name: "Issue", exact: true });

  // 1. Sourcing confirms the order; the warehouse records 3 rolls (300 m) and posts.
  await signInAs(page, "Aditi Rao");
  await page.goto(viewUrl("purchase-orders", "po-in-000218"));
  await main.getByRole("button", { name: "Mark confirmed" }).click();
  await expect(currentStep(page)).toHaveText("Confirmed");
  await switchTo(page, "Rajesh Patil");
  await page.goto("/buying/receipts/new?po=po-in-000218");
  await page.getByLabel("Quantity received, line 1").fill("300");
  const rolls: [string, string, string][] = [["100", "DL-118", "A"], ["100", "DL-118", "A"], ["100", "DL-121", "B"]];
  for (const [i, [qty, lot, shade]] of rolls.entries()) {
    await page.getByRole("button", { name: "Add a roll, line 1" }).click();
    await page.getByLabel(`Roll ${i + 1} quantity, line 1`).fill(qty);
    await page.getByLabel(`Roll ${i + 1} dye lot, line 1`).fill(lot);
    await page.getByLabel(`Roll ${i + 1} shade, line 1`).fill(shade);
  }
  // Refusal (AC 6): roll 3 at 50 m makes the rolls 250 m on a 300 m line; nothing posts and the form stays open.
  await page.getByLabel("Roll 3 quantity, line 1").fill("50");
  await page.getByRole("button", { name: "Post this receipt" }).click();
  await expect(page.getByText("The rolls add up to 250 m, not the 300 m received.")).toBeVisible();
  await expect(page).toHaveURL(/\/buying\/receipts\/new/);
  await page.getByLabel("Roll 3 quantity, line 1").fill("100");
  await page.getByRole("button", { name: "Post this receipt" }).click();
  await expect(page).toHaveURL(/\/buying\/receipts\/view\/?\?id=/);
  const grn = (await main.getByText(/^GRN-\d{6}$/).first().textContent())!.trim();
  const [r1, r2, r3] = [1, 2, 3].map((n) => `${grn}-0${n}`);
  await expect(main.getByText("Into stock: 65.217 kg")).toBeVisible();

  // 2. Warehouse cannot decide; QC passes 01 and 03 and holds 02.
  await page.goto("/stock/rolls");
  await expect(main.getByText("Only quality control or the founder can pass, hold or reject rolls.")).toBeVisible();
  await expect(main.getByRole("checkbox")).toHaveCount(0);
  await switchTo(page, "Meera Iyer");
  await main.getByRole("checkbox", { name: `Select roll ${r1}` }).check();
  await main.getByRole("checkbox", { name: `Select roll ${r3}` }).check();
  await main.getByRole("button", { name: "Pass 2 rolls" }).click();
  await expect(main.getByRole("row").filter({ hasText: r1 })).toContainText("Ready");
  await main.getByRole("checkbox", { name: `Select roll ${r2}` }).check();
  await main.getByRole("button", { name: "Hold 1 roll" }).click();
  await pick(page, dialog.getByRole("combobox", { name: "Defect type" }), "Shade difference");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByRole("row").filter({ hasText: r2 })).toContainText("On hold");

  // 3. Warehouse issues to PO-IN-000222: roll 02 (on hold) is not offered; 01 whole and 03 in part carry two shades.
  await switchTo(page, "Rajesh Patil");
  await page.goto(viewUrl("purchase-orders", "po-in-000222"));
  await components.getByRole("button", { name: "Issue materials" }).click();
  await dialog.getByLabel("From", { exact: true }).selectOption({ label: "Bhiwandi warehouse" });
  const group = dialog.getByRole("group", { name: "Rolls of FAB-JER-EMB · Single jersey 180 gsm · Ember" });
  await expect(group.getByText("21.74 kg left · lot DL-118 · shade A")).toBeVisible();
  await expect(group.getByText("21.74 kg left · lot DL-121 · shade B")).toBeVisible();
  await expect(dialog.getByLabel(`Issue roll ${r2}`)).toHaveCount(0);
  await dialog.getByLabel(`Issue roll ${r1}`).check();
  await dialog.getByLabel(`Issue roll ${r3}`).check();
  await dialog.getByLabel(`Quantity from roll ${r3}`).fill("15");
  await expect(dialog.getByText("Rolls of 2 shades: A, B. Ask the factory to cut each shade separately.")).toBeVisible();
  await issue.click();
  await expect(dialog).toBeHidden();
  await expect(components.getByRole("listitem").filter({ hasText: `roll ${r1}` })).toBeVisible();
  await expect(components.getByRole("listitem").filter({ hasText: `roll ${r3}` })).toBeVisible();

  // 4. Roll 03 has 21.739 - 15 = 6.739 kg left: 10 is refused; 36.739 issued plus 241 loose = 277.739, over the 277.2 cap.
  await components.getByRole("button", { name: "Issue materials" }).click();
  await dialog.getByLabel("From", { exact: true }).selectOption({ label: "Bhiwandi warehouse" });
  await expect(dialog.getByLabel(`Issue roll ${r1}`)).toHaveCount(0); // used up
  await dialog.getByLabel(`Issue roll ${r3}`).check();
  await expect(dialog.getByLabel(`Quantity from roll ${r3}`)).toHaveValue("6.739");
  await dialog.getByLabel(`Quantity from roll ${r3}`).fill("10");
  await issue.click();
  await expect(dialog.getByText(`Roll ${r3} has 6.739 kg left; issue at most that.`)).toBeVisible();
  await dialog.getByLabel(`Issue roll ${r3}`).uncheck();
  await jerseyQty.fill("241");
  await issue.click();
  await expect(dialog.getByText("Single jersey 180 gsm in Ember: that is more than the 5% allowed over what the work order needs")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // 5. The rolls page: 01 used up, 03 ready with 6.739 kg left (shown to 2 decimals).
  await page.goto("/stock/rolls");
  await page.getByRole("radio", { name: "All" }).click();
  await expect(main.getByRole("row").filter({ hasText: r1 })).toContainText("Used up");
  const row3 = main.getByRole("row").filter({ hasText: r3 });
  await expect(row3).toContainText("Ready");
  await expect(row3).toContainText("6.74 kg");

  // 6. Refusal (AC 6): a store user sees the rolls read-only, with the R6 sentence, no ticks and no buttons.
  await switchTo(page, "Priya Nair");
  await page.goto("/stock/rolls");
  await expect(main.getByText("Only quality control or the founder can pass, hold or reject rolls.")).toBeVisible();
  await expect(main.getByRole("row").filter({ hasText: r3 })).toBeVisible();
  await expect(main.getByRole("checkbox")).toHaveCount(0);
  await expect(main.getByRole("button", { name: /^(Pass|Hold|Reject) / })).toHaveCount(0);
});
