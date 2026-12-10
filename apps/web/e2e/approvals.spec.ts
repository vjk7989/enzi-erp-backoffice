import { type Page } from "@playwright/test";
import { currentStep, expect, localDate, pick, reload, signInAs, switchTo, test, viewRe, viewUrl } from "./flow";

// Plan Phase 1b SB1.1 / SB3.1: PO approvals per threshold and role (ADR-033 + addendum 1).
// Demo rules: PO from ₹2,00,000 → founder; from ₹10,00,000 → founder then finance. Value = total incl. tax, maxValue inclusive.

/** Sourcing raises a Shree jersey PO with tax 0, so the total is exactly qty × rate. Returns the PO view URL. */
async function raisePo(page: Page, qty: number, rate: number, purpose: string) {
  await page.goto("/buying/purchase-orders/new");
  await pick(page, "Supplier", /^Shree Textiles Surat/);
  await pick(page, "Deliver to", "Bhiwandi warehouse");
  await page.getByLabel("What it is for").fill(purpose);
  await pick(page, "Material, line 1", /^FAB-JER-BON/);
  await page.getByLabel("Quantity, line 1").fill(String(qty));
  await page.getByLabel("Rate, line 1").fill(String(rate));
  await page.getByLabel("Tax percent, line 1").fill("0");
  await page.getByLabel("Due date, line 1").fill(localDate(30));
  await page.getByRole("button", { name: "Save and send" }).click();
  await expect(page).toHaveURL(viewRe("purchase-orders"));
  return page.url();
}

const approval = (page: Page) => page.getByRole("main").getByLabel("Approval", { exact: true });

test("a PO one rupee under ₹2 lakh is sent straight away, with no approval step", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await raisePo(page, 1, 199999, "E2E just under the threshold");
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(approval(page)).toHaveCount(0);
  await reload(page);
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(main.getByText("Waiting for approval", { exact: true })).toHaveCount(0);
});

test("a PO of exactly ₹2 lakh waits for the founder: sourcing cannot approve, Sujith approves and it is sent", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  const poUrl = await raisePo(page, 1000, 200, "E2E at the threshold");

  // Pending approval: the stepper still points at Draft, the pill says why.
  await expect(main.getByText("Waiting for approval", { exact: true })).toBeVisible();
  await expect(currentStep(page)).toHaveText("Draft");
  await expect(approval(page)).toContainText("Level 1 · Founder");
  await expect(approval(page).getByText("Waiting for founder to decide.")).toBeVisible();
  await expect(approval(page).getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(approval(page).getByRole("button", { name: "Reject" })).toHaveCount(0);
  // The submitter may withdraw; nobody may edit it while it waits.
  await expect(approval(page).getByRole("button", { name: "Withdraw" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Change this order" })).toHaveCount(0);

  await reload(page);
  await expect(main.getByText("Waiting for approval", { exact: true })).toBeVisible();

  // The founder approves it, and it goes out.
  await switchTo(page, "Sujith");
  await page.goto(poUrl);
  await approval(page).getByRole("button", { name: "Approve", exact: true }).click();
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(approval(page)).toHaveCount(0);
  await reload(page);
  await expect(currentStep(page)).toHaveText("Sent");
  await expect(main.getByText("Waiting for approval", { exact: true })).toHaveCount(0);
});

test("the seeded PO-IN-000220 waits for finance at level 2: Farah sees it on Today, approves it, and it is sent", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await expect(main.getByText(/^Waiting for your approval: PO-IN-000220 ₹/).first()).toBeVisible();

  await page.goto(viewUrl("purchase-orders", "po-in-000220"));
  await expect(main.getByText("PO-IN-000220", { exact: true }).first()).toBeVisible();
  await expect(main.getByText("Waiting for approval", { exact: true })).toBeVisible();
  // Level 1 already approved by the founder; level 2 is finance and is Farah's to decide.
  await expect(approval(page)).toContainText("Level 1 · Founder");
  await expect(approval(page)).toContainText("Sujith");
  await expect(approval(page)).toContainText("Level 2 · Finance");
  await approval(page).getByRole("button", { name: "Approve", exact: true }).click();
  await expect(currentStep(page)).toHaveText("Sent");

  await reload(page);
  await expect(currentStep(page)).toHaveText("Sent");
  await page.goto("/today");
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(main.getByText(/^Waiting for your approval: PO-IN-000220 /)).toHaveCount(0);
});

test("sourcing does not see the level-2 approval of PO-IN-000220 as theirs and has no Approve button", async ({ page }) => {
  await signInAs(page, "Aditi Rao");
  await page.goto(viewUrl("purchase-orders", "po-in-000220"));
  await expect(approval(page)).toContainText("Level 2 · Finance");
  await expect(approval(page).getByText("Waiting for finance to decide.")).toBeVisible();
  await expect(approval(page).getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
});

test("rejecting needs a reason; a rejected PO is back in draft with the reason shown", async ({ page }) => {
  const main = page.getByRole("main");
  const reason = "Rate is above the agreed price list.";
  await signInAs(page, "Aditi Rao");
  const poUrl = await raisePo(page, 1000, 312, "E2E to be rejected");
  await expect(main.getByText("Waiting for approval", { exact: true })).toBeVisible();

  await switchTo(page, "Sujith");
  await page.goto(poUrl);
  await approval(page).getByRole("button", { name: "Reject" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Reject this approval" })).toBeVisible();

  // Empty and blank reasons are refused; the order stays waiting.
  await dialog.getByRole("button", { name: "Reject it" }).click();
  await expect(dialog.getByText("Say why you are rejecting it.")).toBeVisible();
  await dialog.getByLabel("Reason").fill("   ");
  await dialog.getByRole("button", { name: "Reject it" }).click();
  await expect(dialog.getByText("Say why you are rejecting it.")).toBeVisible();
  // `main` is aria-hidden behind the modal, so look past roles here.
  await expect(page.getByText("Waiting for approval", { exact: true })).toBeVisible();

  await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByRole("button", { name: "Reject it" }).click();
  await expect(dialog).toBeHidden();
  await expect(currentStep(page)).toHaveText("Draft");
  await expect(main.getByText("Waiting for approval", { exact: true })).toHaveCount(0);
  await expect(approval(page)).toContainText("Rejected");
  await expect(approval(page)).toContainText(reason);

  // The raiser sees the reason after a reload and can send it again.
  await switchTo(page, "Aditi Rao");
  await page.goto(poUrl);
  await reload(page);
  await expect(currentStep(page)).toHaveText("Draft");
  await expect(approval(page)).toContainText(reason);
  await expect(main.getByRole("button", { name: "Send to Shree Textiles Surat" })).toBeVisible();
});

test("Settings → Approval rules is read-only for sourcing; the founder edits a threshold and it applies", async ({ page }) => {
  const main = page.getByRole("main");
  const rule = main.getByRole("row").filter({ hasText: "Orders from ₹2,00,000" });

  await signInAs(page, "Aditi Rao");
  await page.goto("/settings/approvals");
  await expect(main.getByRole("heading", { level: 1, name: "Approval rules" })).toBeVisible();
  await expect(main.getByText("Only the founder can change these.")).toBeVisible();
  await expect(main.getByText("Demo thresholds — ENZI to confirm.")).toBeVisible();
  await expect(rule).toContainText("₹2,00,000 and above");
  await expect(main.getByRole("button", { name: "Add a rule" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: /^Edit / })).toHaveCount(0);
  await expect(main.getByRole("button", { name: /^Switch (off|on) / })).toHaveCount(0);

  await switchTo(page, "Sujith");
  await page.goto("/settings/approvals");
  await main.getByRole("button", { name: "Edit Orders from ₹2,00,000" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Edit this rule" })).toBeVisible();

  // A negative threshold is refused.
  await dialog.getByLabel("From value (₹)").fill("-1");
  await dialog.getByRole("button", { name: "Save the rule" }).click();
  await expect(dialog.getByText("Enter a value of zero or more")).toBeVisible();

  await dialog.getByLabel("From value (₹)").fill("300000");
  await dialog.getByRole("button", { name: "Save the rule" }).click();
  await expect(dialog).toBeHidden();
  await expect(rule).toContainText("₹3,00,000 and above");
  await reload(page);
  await expect(rule).toContainText("₹3,00,000 and above");

  // The new threshold applies: ₹2,99,999 now goes straight out.
  await switchTo(page, "Aditi Rao");
  await raisePo(page, 1, 299999, "E2E under the raised threshold");
  await expect(currentStep(page)).toHaveText("Sent");
});
