import { currentStep, expect, localDate, pick, reload, signInAs, switchTo, test } from "./flow";

// Plan "Shared rules" (sample gate; designer AND founder approve a sample), T1.11 S1.11.1, T1.5 S1.5.1.
test("a PO for a material that needs a sample cannot be confirmed until designer and founder approve one", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");

  // Linen poplin in Sage needs a sample; the only one (SMP-000002) has arrived but nobody has approved it.
  await page.goto("/buying/purchase-orders/new");
  await pick(page, "Supplier", /^Fios do Douro/);
  await pick(page, "Deliver to", "Kavya Apparels Tiruppur");
  await pick(page, "Material, line 1", /^FAB-LIN-SAG/);
  await main.getByLabel("Quantity, line 1").fill("300");
  await main.getByLabel("Rate, line 1").fill("9.5");
  await main.getByLabel("Due date, line 1").fill(localDate(45));
  await main.getByRole("button", { name: "Save and send" }).click();
  await expect(page).toHaveURL(/\/buying\/purchase-orders\/view\?id=[^&]+$/);
  const poUrl = page.url();

  // About ₹2.6 lakh with tax (300 m × EUR 9.5): at or over ₹2,00,000 the order waits for the founder (SB1.1).
  const approval = main.getByLabel("Approval");
  await expect(main.getByText("Waiting for approval", { exact: true }).first()).toBeVisible();
  await expect(approval).toContainText("Level 1 · Founder");
  await expect(main.getByRole("button", { name: "Mark confirmed" })).toHaveCount(0);
  await switchTo(page, "Sujith");
  await approval.getByRole("button", { name: "Approve" }).click();
  await expect(currentStep(page)).toHaveText("Sent");
  await switchTo(page, "Aditi Rao");
  await expect(currentStep(page)).toHaveText("Sent");

  // Blocked.
  await main.getByRole("button", { name: "Mark confirmed" }).click();
  await expect(page.getByText(/Linen poplin 150 gsm.*Sage needs an approved sample before this order can be confirmed\./)).toBeVisible();
  await reload(page);
  await expect(currentStep(page)).toHaveText("Sent");

  // Designer approves first; the founder slot was waiting on that.
  await page.goto("/buying/samples/view?id=smp-002");
  await expect(main.getByText("SMP-000002").first()).toBeVisible();
  await expect(main.getByRole("button", { name: "Approve as founder" })).toHaveCount(0);
  await switchTo(page, "Kabir Menon");
  await main.getByRole("button", { name: "Approve as designer" }).click();
  await expect(main.getByText(/Approved by Kabir Menon on/)).toBeVisible();

  // A designer-only approval does not open the gate yet.
  await switchTo(page, "Aditi Rao");
  await page.goto(poUrl);
  await main.getByRole("button", { name: "Mark confirmed" }).click();
  await expect(page.getByText(/needs an approved sample before this order can be confirmed\./)).toBeVisible();
  await expect(currentStep(page)).toHaveText("Sent");

  // Founder approves second.
  await switchTo(page, "Sujith");
  await page.goto("/buying/samples/view?id=smp-002");
  await main.getByRole("button", { name: "Approve as founder" }).click();
  await expect(main.getByText(/Approved by Sujith on/)).toBeVisible();
  await reload(page);
  await expect(main.getByText(/Approved by Kabir Menon on/)).toBeVisible();
  await expect(main.getByText(/Approved by Sujith on/)).toBeVisible();

  // Now confirming works and sticks.
  await switchTo(page, "Aditi Rao");
  await page.goto(poUrl);
  await main.getByRole("button", { name: "Mark confirmed" }).click();
  await expect(currentStep(page)).toHaveText("Confirmed");
  await reload(page);
  await expect(currentStep(page)).toHaveText("Confirmed");
});
