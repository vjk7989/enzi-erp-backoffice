import { expect, currentStep, pick, signInAs, switchTo, test, viewUrl } from "./flow";
import { PACE_TEE_M, PNG, measureAndAttach, planFinal, recordPass, rowWith } from "./making";

// Plan Phase 5 S5.19 (ADR-047, ADR-049): inspections with the AQL plan, defects with photos and measurements (S5.7, S5.13),
// re-inspection by QC only (3.8), and the final-inspection gate on job-work receipts, desktop and handheld (S5.14).
// Seed: PRD-000001 (PO-IN-000224, 500 Pace Tees at Kavya, tech pack v1) has no final inspection yet.

const dd = (scope: import("@playwright/test").Locator, label: string) => scope.getByText(label, { exact: true }).locator("xpath=following-sibling::dd[1]");

test("QC records a failed final (AQL plan, critical defect with photo, a chest out of tolerance) sent to rework; only QC plans and records round 2, which passes", async ({ page }) => {
  test.setTimeout(240_000);
  const main = page.getByRole("main");
  await signInAs(page, "Meera Iyer");
  const first = await planFinal(page, "prd-000001");
  const firstUrl = page.url();

  await main.getByRole("link", { name: "Record result" }).click();
  await expect(main.getByRole("heading", { level: 1, name: `Record ${first}` })).toBeVisible();
  await expect(main.getByText("Final inspection, round 1, lot of 500 pieces.")).toBeVisible();
  // ISO 2859-1 GII, AQL 4.0, lot 500: code H, 50 pieces, Ac 5 / Re 6.
  await expect(dd(main, "Code letter")).toHaveText("H");
  await expect(dd(main, "Check this many pieces")).toHaveText("50");
  await expect(dd(main, "Accept up to (Ac)")).toHaveText("5");
  await expect(dd(main, "Reject at (Re)")).toHaveText("6");
  await expect(main.getByText("Attach at least one photo or document as evidence.")).toBeVisible();
  await expect(main.getByText("Measure Chest (1 cm below armhole) (CH).")).toBeVisible();

  // A critical defect needs a photo.
  await main.getByRole("button", { name: "Add a defect" }).click();
  await pick(page, "Type of defect 1", "Needle fragment");
  await pick(page, "Class of defect 1", "Critical");
  await main.getByLabel("What is wrong (defect 1)").fill("Needle fragment in the hem");
  await expect(main.getByText("A major or critical defect needs a photo.")).toBeVisible();
  await main.getByLabel("Photo for defect 1 (needed)").setInputFiles({ name: "needle.png", mimeType: "image/png", buffer: PNG });
  await expect(main.getByText("Attached: needle.png")).toBeVisible();
  await expect(main.getByText("A major or critical defect needs a photo.")).toHaveCount(0);

  // Chest at M measured 55 against 52 ± 1: out of tolerance, one more major.
  await measureAndAttach(page, { ...PACE_TEE_M, CH: "55" });
  await expect(main.getByText("Out of tolerance", { exact: true })).toHaveCount(1);
  await expect(main.getByText("critical 1 · major 1 · minor 0")).toBeVisible();
  await expect(main.getByText("Fail", { exact: true })).toBeVisible();
  await expect(main.getByText("Pick an outcome for the failed inspection: rework or send back.")).toBeVisible();
  await pick(page, "What happens to the lot", "Sent to rework");
  await expect(main.getByText("Nothing. The result can be recorded.")).toBeVisible();
  await main.getByRole("button", { name: "Record result" }).click();
  await expect(page).toHaveURL(firstUrl);
  await expect(main.getByText("Failed: sent to rework.")).toBeVisible();
  const defects = main.getByRole("table", { name: "Defects found" });
  await expect(rowWith(page, defects, "Critical")).toContainText("Needle fragment in the hem");
  await expect(rowWith(page, defects, "Critical").getByRole("link", { name: "needle.png" })).toBeVisible();
  await expect(rowWith(page, main.getByRole("table", { name: "Measurements in cm" }), "55")).toContainText("No");

  // The founder may record results but may not plan the re-inspection.
  await switchTo(page, "Sujith");
  await expect(main.getByText("Only quality control can plan a re-inspection.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Plan re-inspection" })).toHaveCount(0);

  // QC plans round 2.
  await switchTo(page, "Meera Iyer");
  await main.getByRole("button", { name: "Plan re-inspection" }).click();
  await expect(page).toHaveURL(/\/making\/inspections\/view\/?\?id=[^&]+$/);
  await expect(page).not.toHaveURL(firstUrl);
  const secondUrl = page.url();
  const second = (await main.getByRole("heading", { level: 1 }).textContent())!.replace("Final inspection ", "").trim();
  await expect(main.getByText("round 2", { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: first, exact: true })).toBeVisible();

  // The founder cannot record round 2, from the page or by typing the record URL.
  await switchTo(page, "Sujith");
  await expect(main.getByText("Only quality control can record a re-inspection.")).toBeVisible();
  await expect(main.getByRole("link", { name: "Record result" })).toHaveCount(0);
  await page.goto(secondUrl.replace("/view", "/record"));
  await expect(main.getByText("You can view this but not change it.")).toBeVisible();
  await expect(main.getByText("Only quality control can record a re-inspection.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Record result" })).toHaveCount(0);

  // QC records round 2 as passed; the first round points to it.
  await switchTo(page, "Meera Iyer");
  await page.goto(secondUrl);
  await recordPass(page);
  await page.goto(firstUrl);
  await expect(main.getByText(`Inspected again as ${second} (round 2, passed).`)).toBeVisible();
  await page.goto("/needs-attention");
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(main.getByRole("link").filter({ hasText: `${first} failed and went to rework` })).toHaveCount(0);
});

test("a receipt on PO-IN-000224 is refused before a passed final, on the desktop form and the handheld; after QC passes the final it posts, capped at what passed", async ({ page }) => {
  test.setTimeout(240_000);
  const main = page.getByRole("main");
  const refusal = "Final inspection has not passed for PRD-000001.";
  await signInAs(page, "Aditi Rao");

  // Sourcing starts work so the order can take deliveries.
  await page.goto(viewUrl("purchase-orders", "po-in-000224"));
  await main.getByRole("button", { name: "Start work" }).click();
  await expect(currentStep(page)).toHaveText("In progress");

  // Desktop: the reason shows before Post, and Post is off.
  await page.goto("/buying/receipts/new?po=po-in-000224");
  await expect(main.getByRole("heading", { level: 1, name: "Record what arrived from Kavya Apparels Tiruppur" })).toBeVisible();
  const post = main.getByRole("button", { name: "Post this receipt" });
  await expect(main.getByText(refusal)).toBeVisible();
  await expect(post).toBeDisabled();

  // Handheld: the same refusal from the same posting path; nothing is received.
  await switchTo(page, "Rajesh Patil");
  await page.goto("/m/receive-goods");
  await page.getByRole("button", { name: "PO-IN-000224 · Kavya Apparels Tiruppur", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "PO-IN-000224" })).toBeVisible();
  await page.getByRole("button", { name: "One more Pace Tee, stitched in Ember M", exact: true }).click();
  await expect(page.getByText("expected 500 · good 1 · damaged 0")).toBeVisible();
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByText(refusal)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PO-IN-000224");

  // QC passes a final on PRD-000001 (lot 500).
  await page.goto("/today");
  await switchTo(page, "Meera Iyer");
  await planFinal(page, "prd-000001");
  await recordPass(page);

  // Desktop again: more than passed is refused; within it posts.
  await switchTo(page, "Aditi Rao");
  await page.goto("/buying/receipts/new?po=po-in-000224");
  await expect(main.getByRole("heading", { level: 1, name: "Record what arrived from Kavya Apparels Tiruppur" })).toBeVisible();
  await expect(main.getByText(refusal)).toHaveCount(0);
  await expect(post).toBeEnabled();
  await main.getByLabel("Quantity received, line 1").fill("501");
  await expect(main.getByText("Only 500 pieces have passed final inspection and are still to receive on this line.")).toBeVisible();
  await expect(post).toBeDisabled();
  await main.getByLabel("Quantity received, line 1").fill("100");
  await main.getByLabel("Size M, line 1", { exact: true }).fill("100");
  await expect(post).toBeEnabled();
  await post.click();
  await expect(page).toHaveURL(/\/buying\/receipts\/view\/?\?id=/);
  await expect(main.getByText(/^GRN-\d{6}$/).first()).toBeVisible();
  await expect(main.getByRole("row").filter({ hasText: "Pace Tee" })).toContainText("Awaiting inspection");
});

test("QC's Needs attention lists the due mill inspection and the in-line lot waiting for re-inspection", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Meera Iyer");
  await page.goto("/needs-attention");
  await expect(main.getByRole("link").filter({ hasText: "Mill inspection INS-000007 is due" })).toHaveCount(1);
  const re = main.getByRole("link").filter({ hasText: "INS-000004 failed and went to rework: re-inspect" });
  await expect(re).toHaveCount(1);
  await re.click();
  await expect(page).toHaveURL(/\/making\/inspections\/view\/?\?id=ins-000004$/);
  await expect(main.getByText("Failed: sent to rework.")).toBeVisible();
  // Round 2 is already planned, so there is no second Plan re-inspection.
  await expect(main.getByRole("button", { name: "Plan re-inspection" })).toHaveCount(0);
  await expect(main.getByText(/^Inspected again as INS-000005 \(round 2, planned\)\.$/)).toBeVisible();
});
