import { type Locator, type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";

// Plan S3.5.1 (ADR-034 §6, §7; addendum 1): a till day at Bandra — open with a float → enrol a member → sales, one paid with
// points + card → a counter return → close with a cash difference and a reason → the till-difference attention item is
// finance's → finance reviews and the item clears.

const NEW_PHONE = "9876500011";
const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rupees = (text: string) => Number(text.replace(/[^\d.-]/g, ""));

/** The Expected cell of a payment method's row in the close dialog. */
const expectedCell = (dialog: Locator, method: string) => dialog.getByRole("row").filter({ has: dialog.page().getByRole("cell", { name: method, exact: true }) }).getByRole("cell").nth(1);

/** Finds a customer on the till by phone (retrying until hydration keeps the typed number). */
async function findCustomer(page: Page, phone: string, shows: RegExp) {
  const main = page.getByRole("main");
  await expect(async () => {
    await main.getByLabel("Customer mobile number").fill(phone);
    await main.getByRole("button", { name: "Find customer" }).click();
    await expect(main.getByRole("status").filter({ hasText: shows })).toBeVisible({ timeout: 1_000 });
  }).toPass();
}

/** Pays in the tender dialog and waits for the receipt; returns the receipt number. */
async function pay(page: Page, tenders: { card?: string; points?: string; cash?: string }) {
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Take payment" }).click();
  const dialog = page.getByRole("dialog", { name: "Take payment" });
  if (tenders.points) await dialog.getByLabel("Points to use").fill(tenders.points);
  if (tenders.card) await dialog.getByLabel("Card (₹)").fill(tenders.card);
  if (tenders.cash) await dialog.getByLabel("Cash received (₹)").fill(tenders.cash);
  await expect(dialog.getByRole("status")).toHaveText(/^(Paid in full|Change to give .*)$/);
  await dialog.getByRole("button", { name: "Complete sale" }).click();
  await expect(page).toHaveURL(/\/selling\/sales\/view\/?\?id=/);
  const number = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  expect(number).toMatch(/^BD-R-\d+$/);
  return number;
}

test("till day at Bandra: open, enrol, sell with points + card, counter return, close ₹200 short with a reason; finance owns the attention item and reviews it", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");

  await signInAs(page, "Priya Nair");
  await page.goto("/selling/till");
  await expect(main.getByRole("heading", { level: 1, name: "Till" })).toBeVisible();
  await expect(main.getByText("Mumbai Bandra store", { exact: true })).toBeVisible();
  // A store user has no store chooser.
  await expect(main.getByRole("radiogroup", { name: "Store" })).toHaveCount(0);

  // The seeded session is still open from this morning: close it at exactly what is expected (no reason needed).
  await main.getByRole("button", { name: "Close the till" }).click();
  let dialog = page.getByRole("dialog", { name: "Close the till" });
  for (const m of ["Cash", "Card", "Store credit", "Points"]) {
    const expected = rupees((await expectedCell(dialog, m).textContent())!);
    await dialog.getByLabel(`Counted ${m.toLowerCase()}`).fill(String(expected));
  }
  await expect(dialog.getByLabel("Reason for the difference")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close and send to head office" }).click();
  await expect(dialog).toBeHidden();

  // 1. Open a new session: a blank float is refused, then ₹2,000.
  await expect(main.getByText("No till session is open at this store.", { exact: false })).toBeVisible();
  await main.getByRole("button", { name: "Open till" }).click();
  await expect(main.getByRole("alert")).toBeVisible();
  await main.getByLabel("Float (₹)").fill("2000");
  await main.getByRole("button", { name: "Open till" }).click();
  await expect(main.getByRole("button", { name: "Close the till" })).toBeVisible();

  // 2. Enrol a new customer at the counter with the demo code.
  await main.getByRole("button", { name: "Enrol" }).click();
  const enrol = page.getByRole("dialog", { name: "Enrol a member" });
  await enrol.getByLabel("Mobile number").fill(NEW_PHONE);
  await enrol.getByRole("button", { name: "Send code" }).click();
  const code = /Code sent \(demo\): (\S+)/.exec((await enrol.getByRole("status").textContent())!)![1];
  await enrol.getByLabel("Code").fill(code);
  await enrol.getByLabel("WhatsApp messages").check();
  await enrol.getByRole("button", { name: "Enrol" }).click();
  await expect(enrol).toBeHidden();
  await expect(main.getByRole("status").filter({ hasText: "Member · 0 points" })).toBeVisible();

  // 3a. First sale by card (style → colour → size picker), at the member price; it earns points.
  await main.getByRole("radio", { name: "Pace Tee" }).click();
  await main.getByRole("radio", { name: "Ember" }).click();
  await main.getByRole("listitem").filter({ hasText: /ready here/ }).getByRole("button", { name: "M", exact: true }).click();
  await expect(main.getByText("Pace Tee · Ember · M × 1")).toBeVisible();
  await expect(main.getByText("Total ₹2,299.00")).toBeVisible();
  const firstSale = await pay(page, { card: "2299" });
  await expect(main.getByText("Card: ₹2,299.00 · Approved (demo)")).toBeVisible();
  const earned = Number(/Points earned: (\d+)/.exec((await main.getByText(/^Points earned: \d+$/).textContent())!)![1]);
  expect(earned).toBeGreaterThan(0);
  const firstSaleUrl = page.url();

  // 3b. Second sale paid with all those points plus card.
  // E35.5: points wait until the 15-day return window has ended, so this sale is made 16 days on.
  await page.clock.setSystemTime(Date.now() + 16 * 86_400_000);
  await page.goto("/selling/till");
  await findCustomer(page, NEW_PHONE, new RegExp(`Member · ${earned} points`));
  await main.getByLabel("SKU code").fill("sku-pace-tee-ember-l");
  await main.getByRole("button", { name: "Add item" }).click();
  await expect(main.getByText("Pace Tee · Ember · L × 1")).toBeVisible();
  // More points than the customer has are refused.
  await main.getByRole("button", { name: "Take payment" }).click();
  const tender = page.getByRole("dialog", { name: "Take payment" });
  await expect(tender.getByText(`Available ${earned} points`)).toBeVisible();
  await tender.getByLabel("Points to use").fill(String(earned + 1));
  await tender.getByLabel("Card (₹)").fill(String(2299 - earned - 1));
  await tender.getByRole("button", { name: "Complete sale" }).click();
  await expect(tender.getByRole("alert")).toBeVisible();
  await tender.getByRole("button", { name: "Back to the till" }).click();
  const secondSale = await pay(page, { points: String(earned), card: String(2299 - earned) });
  expect(secondSale).not.toBe(firstSale);
  await expect(main.getByText(`Points: ${money(earned)}`)).toBeVisible();
  await expect(main.getByText(`Card: ${money(2299 - earned)} · Approved (demo)`)).toBeVisible();
  await expect(main.getByRole("region", { name: "Payment" })).toContainText(/Tax invoice: ?MH-BD-\d{4}-\d+$/);

  // Back to today: the first sale is returned inside its window.
  await page.clock.setSystemTime(new Date());

  // 4. A counter return of the first sale: refunded as store credit with a credit note.
  await page.goto(firstSaleUrl);
  await main.getByRole("button", { name: "Return items" }).click();
  const ret = page.getByRole("dialog", { name: "Return items" });
  await pick(page, ret.getByRole("combobox", { name: "Reason" }), "Too large");
  await ret.getByLabel("Ready (sku-pace-tee-ember-m)").fill("1");
  await ret.getByRole("button", { name: "Refund as store credit" }).click();
  await expect(ret.getByRole("status")).toContainText("Refunded ₹2,299.00 as store credit. Credit note");
  await ret.getByRole("button", { name: "Done" }).click();
  await expect(ret).toBeHidden();
  await expect(main.getByRole("region", { name: "Returns" })).toContainText("refunded ₹2,299.00 as store credit · Credit note:");
  await expect(main.getByRole("button", { name: "Return items" })).toHaveCount(0);

  // 5. Close the session ₹200 short in cash; a difference needs a reason.
  await page.goto("/selling/till");
  await main.getByRole("button", { name: "Close the till" }).click();
  dialog = page.getByRole("dialog", { name: "Close the till" });
  const cash = rupees((await expectedCell(dialog, "Cash").textContent())!);
  expect(cash).toBe(2000);
  await expect(expectedCell(dialog, "Card")).toHaveText(money(2299 + 2299 - earned));
  await expect(expectedCell(dialog, "Points")).toHaveText(money(earned));
  await dialog.getByLabel("Counted cash").fill(String(cash - 200));
  await dialog.getByLabel("Counted card").fill(String(2299 + 2299 - earned));
  await dialog.getByLabel("Counted store credit").fill("0");
  await dialog.getByLabel("Counted points").fill(String(earned));
  await expect(dialog.getByRole("row").filter({ hasText: /^Cash/ })).toContainText("₹-200.00");
  await dialog.getByRole("button", { name: "Close and send to head office" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("Reason for the difference").fill("Change given twice to one customer");
  await dialog.getByRole("button", { name: "Close and send to head office" }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByRole("button", { name: "Open till" })).toBeVisible();

  // 7. Before the review: the till-difference item is finance's (Farah's).
  const item = main.getByRole("link").filter({ hasText: /Mumbai Bandra store till closed ₹200(\.00)? short: review the session/ });
  await switchTo(page, "Farah Khan");
  await page.goto("/needs-attention");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Farah Khan");
  await expect(item).toContainText("Till difference");

  // 6. Finance reviews it from the Difference chip.
  await page.goto("/selling/till-sessions");
  await main.getByRole("radio", { name: "Difference" }).click();
  const row = main.getByRole("row").filter({ hasText: "Mumbai Bandra store" }).filter({ hasText: "Waiting for review" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("₹-200.00");
  await row.getByRole("link", { name: "Mumbai Bandra store" }).click();
  await expect(main.getByText("Reason for the difference: Change given twice to one customer")).toBeVisible();
  await expect(main.getByRole("link", { name: firstSale })).toBeVisible();
  await expect(main.getByRole("link", { name: secondSale })).toBeVisible();
  // A blank note is refused.
  await main.getByRole("button", { name: "Review", exact: true }).click();
  await expect(main.getByRole("alert")).toBeVisible();
  await main.getByLabel("Review note").fill("Counted with Priya; cashier briefed");
  await main.getByRole("button", { name: "Review", exact: true }).click();
  await expect(main.getByText("Review note: Counted with Priya; cashier briefed (Farah Khan)")).toBeVisible();
  await expect(main.getByText("Reviewed", { exact: true })).toBeVisible();

  // After the review the item is gone.
  await page.goto("/needs-attention");
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(item).toHaveCount(0);
});

test("the till's Enrol dialog starts fresh for the next customer, and refuses a number that is already a member", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Priya Nair");
  await page.goto("/selling/till");
  await expect(main.getByRole("button", { name: "Close the till" })).toBeVisible();

  const enrol = page.getByRole("dialog", { name: "Enrol a member" });
  await main.getByRole("button", { name: "Enrol" }).click();
  await enrol.getByLabel("Mobile number").fill(NEW_PHONE);
  await enrol.getByRole("button", { name: "Send code" }).click();
  const code = /Code sent \(demo\): (\S+)/.exec((await enrol.getByRole("status").textContent())!)![1];
  await enrol.getByLabel("Code").fill(code);
  await enrol.getByRole("button", { name: "Enrol" }).click();
  await expect(enrol).toBeHidden();

  // The next customer at the same counter: the form is blank and the number can be typed.
  await main.getByRole("button", { name: "Enrol" }).click();
  await expect(enrol.getByLabel("Mobile number")).toBeEnabled();
  await expect(enrol.getByLabel("Mobile number")).toHaveValue("");
  // A number that is already a member is refused before any code is sent.
  await enrol.getByLabel("Mobile number").fill(NEW_PHONE);
  await enrol.getByRole("button", { name: "Send code" }).click();
  await expect(enrol.getByRole("alert")).toHaveText("Already a member");
});
