import { type Page } from "@playwright/test";
import { expect, pick, reload, signInAs, switchTo, test } from "./flow";

// Plan S3.5.1 (ADR-034 §1, §3, §5; addendum 1): a demo-paid web order → change a size → partial shipment → invoice
// (IGST for a Delhi ship-to from Bhiwandi, MH) → ship → three failed deliveries → RTO → received at Bhiwandi, inspected →
// refunded as store credit with a credit note. A second order to Pune (MH) is invoiced CGST + SGST.

/** Rohan Desai (cus-007), a seeded member with no store credit. */
const ROHAN = { phone: "9800010007", name: "Rohan Desai", id: "cus-007" };

/** Rupees in a "₹1,234.50" text, as a number. */
const rupees = (text: string) => Number(text.replace(/[^\d.-]/g, ""));

/** The customer page's store-credit balance. */
async function creditBalance(page: Page, customerId: string) {
  await page.goto(`/selling/customers/view?id=${customerId}`);
  const line = page.getByRole("main").getByRole("region", { name: "Store credit" }).getByText(/^Balance: /);
  await expect(line).toBeVisible();
  return rupees((await line.textContent())!);
}

/** Fills the demo order form for one line of Pace Tee in Ember and pays by UPI; lands on the new order. */
async function placeOrder(page: Page, o: { name: string; city: string; state: string; pin: string; size: string; qty: number }) {
  const main = page.getByRole("main");
  await page.goto("/selling/orders");
  await main.getByRole("link", { name: "Record a paid web order (demo)" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Record a paid web order (demo)" })).toBeVisible();
  const phone = main.getByLabel("Customer mobile number");
  // Typing before hydration is wiped, so retry until the status line answers.
  await expect(async () => {
    await phone.fill(ROHAN.phone);
    await expect(main.getByRole("status")).toContainText(`${ROHAN.name}, member: member prices apply.`, { timeout: 1_000 });
  }).toPass();
  await main.getByLabel("Ship to: name").fill(o.name);
  await main.getByLabel("Address line").fill("12 Test Lane");
  await main.getByLabel("City").fill(o.city);
  await pick(page, "State", new RegExp(`^${o.state}$`));
  await main.getByLabel("PIN code").fill(o.pin);
  await pick(page, "Style", "Pace Tee");
  await pick(page, "Colour", "Ember");
  await pick(page, "Size", new RegExp(`^${o.size}$`));
  await main.getByLabel("Quantity").fill(String(o.qty));
  await expect(main.getByText(/\d+ sellable online · ₹2,299(\.00)? each$/)).toBeVisible();
  await expect(main.getByText(`Order total ₹${(2299 * o.qty).toLocaleString("en-IN")}`, { exact: false })).toBeVisible();
  await main.getByRole("button", { name: "Payment succeeded (demo)" }).click();
  await expect(page).toHaveURL(/\/selling\/orders\/view\/?\?id=/);
  const number = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  expect(number).not.toBe("");
  return { number, url: page.url() };
}

/** On the order: create a shipment of `qty` of the SKU, pick it, pack and invoice it; returns its section and number. */
async function packShipment(page: Page, sku: string, qty: number) {
  const main = page.getByRole("main");
  await main.getByLabel(new RegExp(`^Pieces of ${sku} to ship \\(\\d+ free\\)$`)).fill(String(qty));
  await main.getByRole("button", { name: "Create shipment" }).click();
  const fulfil = main.locator("section[aria-label]").filter({ has: page.getByRole("button", { name: "Mark picked" }) });
  await expect(fulfil).toHaveCount(1);
  const number = (await fulfil.getAttribute("aria-label"))!;
  const section = main.getByRole("region", { name: number, exact: true });
  await expect(section.getByRole("table", { name: `Pick list for ${number}` })).toBeVisible();
  await section.getByRole("button", { name: "Mark picked" }).click();
  await section.getByRole("button", { name: "Pack and invoice" }).click();
  await expect(section.getByRole("link", { name: "Open invoice" })).toBeVisible();
  return { section, number };
}

/** The value next to a label in a description list (detail panels, invoice totals). */
const detail = (page: Page, label: string) => page.getByRole("main").locator("dt", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");

/** The tax invoice's or credit note's totals block. */
async function invoiceTotals(page: Page) {
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  const total = (label: string) => detail(page, label);
  return { taxable: total("Taxable"), cgst: total("CGST"), sgst: total("SGST"), igst: total("IGST"), total: total("Total") };
}

test("web order to Delhi: change size, ship in two parcels (IGST), one fails three times, comes back RTO and is refunded as store credit", async ({ page }) => {
  test.setTimeout(240_000);
  const main = page.getByRole("main");
  const pill = (text: string) => main.getByText(text, { exact: true }).first();

  await signInAs(page, "Neha Kulkarni");
  const creditBefore = await creditBalance(page, ROHAN.id);

  // 1. Customer service records a paid order (demo) for 2 × Pace Tee Ember M, shipping to Delhi.
  const order = await placeOrder(page, { name: "Rohan Desai", city: "New Delhi", state: "DL", pin: "110003", size: "M", qty: 2 });
  await expect(pill("Reserved")).toBeVisible();
  await expect(main.getByText("Paid ₹4,598", { exact: false })).toBeVisible();

  // 2. Change the size of the line to L.
  await pick(page, "New size for Pace Tee · Ember · M", /^L \(\d+ sellable online\)$/);
  await main.getByRole("button", { name: "Change size" }).click();
  await expect(main.getByRole("cell", { name: "Pace Tee · Ember · L", exact: true })).toBeVisible();
  await expect(main.getByRole("cell", { name: "Pace Tee · Ember · M", exact: true })).toHaveCount(0);
  await reload(page);
  await expect(main.getByRole("cell", { name: "Pace Tee · Ember · L", exact: true })).toBeVisible();

  // 3. The warehouse ships 1 of 2 first: the order is partly shipped.
  await switchTo(page, "Rajesh Patil");
  await expect(main.getByRole("heading", { level: 1, name: order.number })).toBeVisible();
  // Changing the order is customer service's; the warehouse has no change card.
  await expect(main.getByRole("heading", { name: "Change the order" })).toHaveCount(0);
  // More than the free pieces is refused and creates nothing.
  await main.getByLabel("Pieces of Pace Tee · Ember · L to ship (2 free)").fill("3");
  await main.getByRole("button", { name: "Create shipment" }).click();
  await expect(main.getByRole("alert")).toBeVisible();
  await expect(main.getByRole("button", { name: "Mark picked" })).toHaveCount(0);
  const first = await packShipment(page, "Pace Tee · Ember · L", 1);

  // 4a. The invoice: Bhiwandi (MH) to a Delhi ship-to is inter-state, so IGST only.
  await first.section.getByRole("link", { name: "Open invoice" }).click();
  await expect(page).toHaveURL(/\/selling\/tax-invoices\/view\/?\?id=/);
  await expect(main.getByText(/· Delhi \(07\)$/)).toBeVisible();
  await expect(main.getByText(/^Issued by GSTIN 27/)).toBeVisible();
  const delhi = await invoiceTotals(page);
  await expect(delhi.igst).not.toHaveText("₹0.00");
  await expect(delhi.cgst).toHaveText("₹0.00");
  await expect(delhi.sgst).toHaveText("₹0.00");
  await expect(delhi.total).toHaveText("₹2,299.00");
  expect(rupees((await delhi.taxable.textContent())!) + rupees((await delhi.igst.textContent())!)).toBeCloseTo(2299, 2);
  const delhiInvoice = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();

  await page.goto(order.url);
  const shipFirst = main.getByRole("region", { name: first.number, exact: true });
  await shipFirst.getByLabel(`Carrier for ${first.number}`).fill("Delhivery");
  await shipFirst.getByLabel(`Tracking no. for ${first.number}`).fill("DLV-E2E-001");
  await shipFirst.getByRole("button", { name: "Ship", exact: true }).click();
  await expect(shipFirst.getByText("Shipped", { exact: true })).toBeVisible();
  await expect(pill("Partly shipped")).toBeVisible();

  // Then the rest ships in a second parcel with its own invoice.
  const second = await packShipment(page, "Pace Tee · Ember · L", 1);
  const shipSecond = main.getByRole("region", { name: second.number, exact: true });
  await shipSecond.getByLabel(`Carrier for ${second.number}`).fill("Delhivery");
  await shipSecond.getByLabel(`Tracking no. for ${second.number}`).fill("DLV-E2E-002");
  await shipSecond.getByRole("button", { name: "Ship", exact: true }).click();
  await expect(shipSecond.getByText("Shipped", { exact: true })).toBeVisible();
  await expect(pill("Shipped")).toBeVisible();
  await expect(main.getByRole("button", { name: "Create shipment" })).toHaveCount(0);

  // 5. Customer service records three failed attempts on the first parcel; the third sends it back (RTO).
  await switchTo(page, "Neha Kulkarni");
  // Customer service has no fulfilment panel; the shipment is found in the shipments list.
  await expect(main.getByRole("heading", { name: "Fulfilment" })).toHaveCount(0);
  // Fully shipped, the order can no longer be changed.
  await page.goto(order.url);
  await expect(main.getByRole("heading", { level: 1, name: order.number })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Change the order" })).toHaveCount(0);
  await page.goto("/selling/shipments");
  await main.getByRole("link", { name: first.number, exact: true }).click();
  await expect(main.getByRole("heading", { level: 1, name: first.number })).toBeVisible();
  for (const attempt of [1, 2, 3]) {
    await main.getByRole("button", { name: "Out for delivery" }).click();
    await main.getByLabel("Reason it was not delivered").fill(`Nobody home, try ${attempt}`);
    if (attempt === 3) await expect(main.getByText("This is the last attempt: the parcel then goes back to us (RTO).")).toBeVisible();
    await main.getByRole("button", { name: `Not delivered (attempt ${attempt} of 3)` }).click();
    if (attempt < 3) await expect(main.getByText(`${attempt} of 3 delivery attempts failed`)).toBeVisible();
  }
  await expect(pill("RTO in transit")).toBeVisible();
  await expect(main.getByText("Three attempts failed. The parcel is on its way back.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Out for delivery" })).toHaveCount(0);
  await expect(main.getByText("Attempt 3: Nobody home, try 3", { exact: false })).toBeVisible();

  // Support sees the RTO in Needs attention.
  await page.goto("/needs-attention");
  await expect(main.getByText(`Shipment ${first.number} for ${order.number} is coming back after 3 failed attempts`)).toBeVisible();

  // 6. The warehouse receives the courier return at Bhiwandi and inspects it.
  await switchTo(page, "Rajesh Patil");
  await page.goto("/selling/customer-returns");
  const rto = main.getByRole("region", { name: "Receive courier return (RTO)" });
  const rtoRow = rto.getByRole("listitem").filter({ hasText: first.number });
  await expect(rtoRow).toContainText(`for ${order.number}, 1 pcs, Delhivery DLV-E2E-001`);
  await rtoRow.getByRole("button", { name: "Receive" }).click();
  await expect(page).toHaveURL(/\/selling\/customer-returns\/view\/?\?id=/);
  const returnUrl = page.url();
  await expect(main.getByText(`RTO return · ${order.number}`)).toBeVisible();
  await expect(pill("Awaiting inspection")).toBeVisible();
  await main.getByLabel("Ready · sku-pace-tee-ember-l").fill("1");
  await main.getByRole("button", { name: "Save inspection" }).click();
  await expect(pill("Inspected, to refund")).toBeVisible();
  await expect(main.getByRole("cell", { name: "1 ready, 0 rework, 0 rejected" })).toBeVisible();
  // The warehouse inspects but does not refund.
  await expect(main.getByRole("button", { name: "Refund as store credit" })).toHaveCount(0);
  // An RTO can be received once: the panel no longer lists it.
  await page.goto("/selling/customer-returns");
  await expect(main.getByText(`RTO return · ${order.number}`)).toHaveCount(0);
  await expect(main.getByRole("region", { name: "Receive courier return (RTO)" }).getByText(first.number)).toHaveCount(0);

  // 6b. Customer service refunds it as store credit.
  await switchTo(page, "Neha Kulkarni");
  await page.goto(returnUrl);
  await main.getByRole("button", { name: "Refund as store credit" }).click();
  await expect(pill("Refunded")).toBeVisible();

  // 7. A credit note exists against the Delhi invoice, and the customer's credit went up by the refund.
  const refunded = rupees((await detail(page, "Store credit").textContent())!);
  expect(refunded).toBeCloseTo(2299, 2);
  const noteLink = detail(page, "Credit note").getByRole("link");
  await expect(noteLink).not.toHaveText("Open credit note");
  const noteNumber = (await noteLink.textContent())!.trim();
  await noteLink.click();
  await expect(page).toHaveURL(/\/selling\/credit-notes\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1, name: noteNumber })).toBeVisible();
  await expect(main.getByText(`Corrects invoice ${delhiInvoice}`, { exact: false })).toBeVisible();
  const credit = await invoiceTotals(page);
  await expect(credit.cgst).toHaveText("₹0.00");
  await expect(credit.igst).not.toHaveText("₹0.00");

  expect(await creditBalance(page, ROHAN.id)).toBeCloseTo(creditBefore + refunded, 2);
  const issued = main.getByRole("region", { name: "Store credit" }).getByRole("row").filter({ has: page.getByRole("cell", { name: "Issued", exact: true }) });
  await expect(issued.filter({ hasText: "₹2,299.00" })).toHaveCount(1);
});

test("web order to Pune: the invoice from Bhiwandi (MH) to an MH ship-to splits the tax as CGST + SGST", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  const order = await placeOrder(page, { name: "Rohan Desai", city: "Pune", state: "MH", pin: "411001", size: "S", qty: 1 });
  const { section } = await packShipment(page, "Pace Tee · Ember · S", 1);
  await section.getByRole("link", { name: "Open invoice" }).click();
  await expect(page).toHaveURL(/\/selling\/tax-invoices\/view\/?\?id=/);
  await expect(main.getByText(/· Maharashtra \(27\)$/)).toBeVisible();
  const pune = await invoiceTotals(page);
  await expect(pune.igst).toHaveText("₹0.00");
  await expect(pune.cgst).not.toHaveText("₹0.00");
  await expect(pune.sgst).not.toHaveText("₹0.00");
  await expect(pune.total).toHaveText("₹2,299.00");
  const [taxable, cgst, sgst] = await Promise.all([pune.taxable, pune.cgst, pune.sgst].map(async (l) => rupees((await l.textContent())!)));
  expect(taxable + cgst + sgst).toBeCloseTo(2299, 2);
  // The odd paisa goes to SGST, so the halves differ by at most one paisa.
  expect(Math.round((sgst - cgst) * 100)).toBeGreaterThanOrEqual(0);
  expect(Math.round((sgst - cgst) * 100)).toBeLessThanOrEqual(1);
  // The register lists it with its place of supply.
  const number = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  await page.goto("/selling/tax-invoices");
  const row = main.getByRole("row").filter({ hasText: number });
  await expect(row).toContainText("Maharashtra (27)");
  expect(order.number).not.toBe(number);
});
