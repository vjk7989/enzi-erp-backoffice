import { type Page } from "@playwright/test";
import { expect, signInAs, test } from "./flow";

// Plan S3.5.1 roles (ADR-034 §7, §8; addendum 1): support cannot sell at the till; a store user sees and works only its own
// store's till; the auditor reads Selling with no action buttons; designer and qc cannot reach /selling.

/** Every Selling action a button or link can start. Read-only users must see none of them. */
const ACTIONS =
  /^(Record a paid web order|Payment succeeded|Reserve waiting lines|Change size|Cancel lines|Create shipment|Mark picked|Pack and invoice|Ship$|Out for delivery|Delivered$|Not delivered|Start a return|Request return|Approve|Decline|Reverse pickup|Receive|Save inspection|Refund|Exchange|Open till$|Close the till|Take payment|Complete sale|Return items|Review$|Enrol|Send .*reminders|Record a review|Mark handled|Save the rules|Create transfers)/;

async function expectNoActions(page: Page, url: string) {
  const main = page.getByRole("main");
  await page.goto(url);
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(main.getByText("You don't have access to Selling.")).toHaveCount(0);
  await expect(main.getByRole("button", { name: ACTIONS })).toHaveCount(0);
  await expect(main.getByRole("link", { name: ACTIONS })).toHaveCount(0);
  // No form fields either, except the reports' date filters (reading, not changing).
  if (!url.startsWith("/selling/reports")) await expect(main.getByRole("textbox")).toHaveCount(0);
  await expect(main.getByRole("spinbutton")).toHaveCount(0);
}

test("support cannot sell at the till, nor review a till session", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Neha Kulkarni");
  await page.goto("/selling/till");
  await expect(main.getByText("You can look at sales but not ring them up.")).toBeVisible();
  await expect(main.getByRole("button", { name: /^(Open till|Close the till|Take payment|Add item)$/ })).toHaveCount(0);
  await expect(main.getByLabel("SKU code")).toHaveCount(0);
  // A seeded Bandra receipt: no return at the counter for support.
  await page.goto("/selling/sales/view?id=sale-seed-01");
  await expect(main.getByRole("heading", { level: 1, name: "BD-R-0001" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Return items" })).toHaveCount(0);
  // Khan Market's closed session waits for finance, not support.
  await page.goto("/selling/till-sessions/view?id=ses-seed-13");
  await expect(main.getByRole("heading", { level: 1, name: "Delhi Khan Market store" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Review", exact: true })).toHaveCount(0);
});

test("a store user sees and works only its own store's till, sessions and receipts", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Priya Nair");

  // The till is Bandra's, with no store chooser.
  await page.goto("/selling/till");
  await expect(main.getByRole("heading", { level: 1, name: "Till" })).toBeVisible();
  await expect(main.getByText("Mumbai Bandra store", { exact: true })).toBeVisible();
  await expect(main.getByRole("radiogroup", { name: "Store" })).toHaveCount(0);
  await expect(main.getByRole("radio", { name: "Delhi Khan Market store" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Close the till" })).toBeVisible();

  // Sessions: only Bandra's are listed, even under All.
  await page.goto("/selling/till-sessions");
  await main.getByRole("radio", { name: "All" }).click();
  await expect(main.getByRole("table")).toContainText("Mumbai Bandra store");
  for (const other of ["Delhi Khan Market store", "Bengaluru Indiranagar store", "Hyderabad Jubilee Hills store"]) {
    await expect(main.getByRole("cell", { name: other })).toHaveCount(0);
  }
  // Another store's session is not found, by link either.
  await page.goto("/selling/till-sessions/view?id=ses-seed-13");
  await expect(main.getByText("We can't find that till session.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Review", exact: true })).toHaveCount(0);

  // Another store's receipt can be read but not returned at Bandra; her own store's can.
  await page.goto("/selling/sales/view?id=sale-seed-04");
  await expect(main.getByRole("heading", { level: 1, name: "KM-R-0001" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Return items" })).toHaveCount(0);
  await page.goto("/selling/sales/view?id=sale-seed-01");
  await expect(main.getByRole("heading", { level: 1, name: "BD-R-0001" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Return items" })).toBeVisible();

  // Overview: the till-differences tile counts only her store (Khan Market's seeded ₹200 short is not hers).
  await page.goto("/selling");
  await expect(main.getByRole("link", { name: /Open till differences/ })).toContainText("0");
});

test("the auditor reads Selling everywhere and sees no action button", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Anil Mehta");
  for (const url of [
    "/selling",
    "/selling/orders",
    "/selling/orders/view?id=ord-seed-01",
    "/selling/orders/view?id=ord-seed-25",
    "/selling/shipments",
    "/selling/shipments/view?id=shp-seed-10",
    "/selling/customer-returns",
    "/selling/customer-returns/view?id=ret-seed-08",
    "/selling/customer-returns/view?id=ret-seed-03",
    "/selling/customer-returns/view?id=ret-seed-02",
    "/selling/customer-returns/view?id=ret-seed-01",
    "/selling/customers",
    "/selling/customers/view?id=cus-003",
    "/selling/membership",
    "/selling/tax-invoices",
    "/selling/till-sessions",
    "/selling/till-sessions/view?id=ses-seed-13",
    "/selling/sales/view?id=sale-seed-01",
    "/selling/reports",
  ]) {
    await test.step(url, () => expectNoActions(page, url));
  }
  // The till itself tells the auditor it is look-only.
  await page.goto("/selling/till");
  await expect(main.getByText("You can look at sales but not ring them up.")).toBeVisible();
  // Typing a new-order URL gives the read-only notice, not a form.
  await page.goto("/selling/orders/new");
  await expect(main.getByText("You can view this but not change it.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Payment succeeded (demo)" })).toHaveCount(0);
});

// Control for the auditor test: the same screens do show their actions to the founder, so the label list is the real one.
test("the founder sees the actions the auditor does not", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  const shows = async (url: string, name: string) => {
    await page.goto(url);
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(main.getByRole("button", { name: ACTIONS }).or(main.getByRole("link", { name: ACTIONS })).filter({ hasText: name }).first()).toBeVisible();
  };
  await shows("/selling/orders", "Record a paid web order (demo)");
  await shows("/selling/customer-returns/view?id=ret-seed-08", "Approve");
  await shows("/selling/customer-returns/view?id=ret-seed-03", "Save inspection");
  await shows("/selling/customer-returns/view?id=ret-seed-02", "Refund as store credit");
  await shows("/selling/till-sessions/view?id=ses-seed-13", "Review");
  await shows("/selling/sales/view?id=sale-seed-01", "Return items");
  await shows("/selling/shipments/view?id=shp-seed-10", "Out for delivery");
  await shows("/selling/membership", "Save the rules");
});

for (const who of ["Kabir Menon", "Meera Iyer"] as const) {
  test(`${who} cannot reach /selling: no menu entry, the access page on every Selling URL`, async ({ page }) => {
    const main = page.getByRole("main");
    await signInAs(page, who);
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Selling/ })).toHaveCount(0);
    for (const url of ["/selling", "/selling/orders", "/selling/till", "/selling/reports", "/selling/orders/view?id=ord-seed-01"]) {
      await page.goto(url);
      await expect(main.getByText("You don't have access to Selling.")).toBeVisible();
      await expect(main.getByRole("button", { name: ACTIONS })).toHaveCount(0);
    }
  });
}
