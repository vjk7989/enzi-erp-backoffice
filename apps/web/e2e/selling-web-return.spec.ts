import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test } from "./flow";

// Plan S3.5.1 (ADR-034 §5, §6; addendum 1): a web return on a delivered order → support approves and books the reverse
// pickup → the warehouse receives and inspects at Bhiwandi → support refunds as store credit with a credit note, the points
// earned on the returned share are reversed → an exchange order is paid from that credit.

/** Kiran Rao (cus-011), a seeded member (not founding: 1 point per ₹100) with no store credit. */
const KIRAN = { phone: "9800010011", name: "Kiran Rao", id: "cus-011" };
const rupees = (text: string) => Number(text.replace(/[^\d.-]/g, ""));
const detail = (page: Page, label: string) => page.getByRole("main").locator("dt", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");

/** Points and store-credit balances from the customer page. */
async function balances(page: Page) {
  const main = page.getByRole("main");
  await page.goto(`/selling/customers/view?id=${KIRAN.id}`);
  const points = main.getByRole("region", { name: "Points" }).getByText(/^Balance: \d+ points/);
  const credit = main.getByRole("region", { name: "Store credit" }).getByText(/^Balance: /);
  await expect(points).toBeVisible();
  await expect(credit).toBeVisible();
  return { points: Number(/Balance: (\d+) points/.exec((await points.textContent())!)![1]), credit: rupees((await credit.textContent())!) };
}

test("web return: approve, reverse pickup, receive and inspect, refund with a credit note and points reversed, then an exchange paid from the credit", async ({ page }) => {
  test.setTimeout(240_000);
  const main = page.getByRole("main");
  const pill = (text: string) => main.getByText(text, { exact: true }).first();

  // A delivered order of 1 × Pace Tee Ember M for a member, paid by UPI.
  await signInAs(page, "Neha Kulkarni");
  const start = await balances(page);
  await page.goto("/selling/orders/new");
  await expect(main.getByRole("heading", { level: 1, name: "Record a paid web order (demo)" })).toBeVisible();
  await expect(async () => {
    await main.getByLabel("Customer mobile number").fill(KIRAN.phone);
    await expect(main.getByRole("status")).toContainText(`${KIRAN.name}, member`, { timeout: 1_000 });
  }).toPass();
  await main.getByLabel("Ship to: name").fill(KIRAN.name);
  await main.getByLabel("Address line").fill("4 Koregaon Park");
  await main.getByLabel("City").fill("Pune");
  await pick(page, "State", /^MH$/);
  await main.getByLabel("PIN code").fill("411001");
  await pick(page, "Style", "Pace Tee");
  await pick(page, "Colour", "Ember");
  await pick(page, "Size", /^M$/);
  await main.getByRole("button", { name: "Payment succeeded (demo)" }).click();
  await expect(page).toHaveURL(/\/selling\/orders\/view\/?\?id=/);
  const orderNo = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  const orderUrl = page.url();
  // Member price ₹2,299 paid in full: 22 points earned (1 per ₹100).
  await expect(main.getByText("Points earned: 22 points")).toBeVisible();

  await switchTo(page, "Rajesh Patil");
  await main.getByLabel(/^Pieces of Pace Tee · Ember · M to ship/).fill("1");
  await main.getByRole("button", { name: "Create shipment" }).click();
  await main.getByRole("button", { name: "Mark picked" }).click();
  await main.getByRole("button", { name: "Pack and invoice" }).click();
  await main.getByLabel(/^Carrier for /).fill("Bluedart");
  await main.getByLabel(/^Tracking no\. for /).fill("BD-E2E-1");
  await main.getByRole("button", { name: "Ship", exact: true }).click();
  await expect(pill("Shipped")).toBeVisible();
  const shipmentLink = main.getByRole("region", { name: /./ }).getByRole("link").first();
  const shipmentNo = (await shipmentLink.textContent())!.trim();
  const invoiceLink = main.getByRole("link", { name: "Open invoice" });
  await invoiceLink.click();
  await expect(page).toHaveURL(/\/selling\/tax-invoices\/view\/?\?id=/);
  await expect(main.getByText(/^Issued by GSTIN /)).toBeVisible();
  const invoiceNo = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();

  await switchTo(page, "Neha Kulkarni");
  await page.goto("/selling/shipments");
  await main.getByRole("link", { name: shipmentNo, exact: true }).click();
  await main.getByRole("button", { name: "Out for delivery" }).click();
  await main.getByRole("button", { name: "Delivered", exact: true }).click();
  await expect(pill("Delivered")).toBeVisible();

  // 1. Start a return from the delivered shipment.
  await main.getByRole("link", { name: "Start a return" }).click();
  await expect(main.getByRole("heading", { level: 1, name: `Return from order ${orderNo}` })).toBeVisible();
  await expect(main.getByText("Shipped 1 · Already returned 0")).toBeVisible();
  // Nothing chosen, or no reason, is refused.
  await main.getByRole("button", { name: "Request return" }).click();
  await expect(main.getByRole("alert")).toHaveText("Choose what to return.");
  await main.getByLabel("Returning now").fill("1");
  await main.getByRole("button", { name: "Request return" }).click();
  await expect(main.getByRole("alert")).toHaveText("Choose a reason for each item.");
  await pick(page, "Reason", "Too small");
  await main.getByRole("button", { name: "Request return" }).click();
  await expect(page).toHaveURL(/\/selling\/customer-returns\/view\/?\?id=/);
  const returnUrl = page.url();
  await expect(main.getByText(`Web return · ${orderNo}`)).toBeVisible();
  await expect(pill("Requested")).toBeVisible();

  // 2. Support approves and books the reverse pickup.
  await main.getByRole("button", { name: "Approve" }).click();
  await expect(pill("Approved")).toBeVisible();
  await main.getByRole("button", { name: "Reverse pickup booked (demo)" }).click();
  await expect(pill("In transit")).toBeVisible();
  // Support cannot receive the parcel at the warehouse.
  await expect(main.getByRole("button", { name: "Receive at Bhiwandi" })).toHaveCount(0);

  // 3. The warehouse receives and inspects.
  await switchTo(page, "Rajesh Patil");
  await page.goto(returnUrl);
  await main.getByRole("button", { name: "Receive at Bhiwandi" }).click();
  await expect(pill("Awaiting inspection")).toBeVisible();
  await main.getByLabel("Ready · sku-pace-tee-ember-m").fill("1");
  await main.getByRole("button", { name: "Save inspection" }).click();
  await expect(pill("Inspected, to refund")).toBeVisible();

  // 4. Support refunds: a credit note against the order's invoice, credit issued, points reversed.
  await switchTo(page, "Neha Kulkarni");
  await page.goto(returnUrl);
  await main.getByRole("button", { name: "Refund as store credit" }).click();
  await expect(pill("Refunded")).toBeVisible();
  const refunded = rupees((await detail(page, "Store credit").textContent())!);
  expect(refunded).toBeCloseTo(2299, 2);
  const noteLink = detail(page, "Credit note").getByRole("link");
  await expect(noteLink).not.toHaveText("Open credit note");
  const noteNo = (await noteLink.textContent())!.trim();
  expect(noteNo).not.toBe(invoiceNo);
  await noteLink.click();
  await expect(main.getByRole("heading", { level: 1, name: noteNo })).toBeVisible();
  await expect(main.getByText(`Corrects invoice ${invoiceNo}`, { exact: false })).toBeVisible();

  await page.goto(orderUrl);
  await expect(main.getByText("Points reversed: 22 points")).toBeVisible();
  const afterRefund = await balances(page);
  expect(afterRefund.points).toBe(start.points);
  expect(afterRefund.credit).toBeCloseTo(start.credit + refunded, 2);
  await expect(main.getByRole("region", { name: "Points" }).getByRole("row").filter({ has: page.getByRole("cell", { name: "Reversed", exact: true }) })).toHaveCount(1);

  // 5. Exchange for size L, paid from that credit; the new order uses the whole refund.
  await page.goto(returnUrl);
  await main.getByLabel("Exchange for SKU code").fill("sku-pace-tee-ember-l");
  await main.getByRole("button", { name: "Exchange" }).click();
  await expect(page).toHaveURL(/\/selling\/orders\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1 })).not.toHaveText(orderNo);
  await expect(main.getByRole("cell", { name: "Pace Tee · Ember · L", exact: true })).toBeVisible();
  await expect(detail(page, "Store credit used")).toHaveText(/^₹2,299(\.00)?$/);
  await expect(detail(page, "Amount paid")).toHaveText(/^₹0(\.00)?$/);
  const end = await balances(page);
  expect(end.credit).toBeCloseTo(start.credit, 2);

  // At zero credit a second exchange is refused.
  await page.goto(returnUrl);
  await main.getByLabel("Exchange for SKU code").fill("sku-pace-tee-ember-l");
  await main.getByRole("button", { name: "Exchange" }).click();
  await expect(main.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/selling\/customer-returns\/view\/?\?id=/);
});
