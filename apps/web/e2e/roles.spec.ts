import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Page } from "@playwright/test";

import { ACCOUNTS, type DemoUser, expect, pick, signInAs, signInWithPassword, signOut, test, userCard } from "./flow";

// ADR-030 / S1.20.1–S1.20.4: one access matrix (packages/domain/src/access.ts) drives the menu, the area guard and every action.
const READ_ONLY = "You can view this but not change it.";
const AREA_LINKS = ["Today", "Needs attention", "Buying", "Stock", "Warehouse", "Making", "Selling", "Money", "Reports", "Settings"] as const;
type Area = (typeof AREA_LINKS)[number];

// A Selling nav child that still has no route of its own (so it is a placeholder), derived so the next wave does not break it.
const SELLING_CHILDREN: [string, string][] = [
  ["Customer returns", "/selling/customer-returns"],
  ["Till", "/selling/till"],
  ["Till sessions", "/selling/till-sessions"],
  ["Customers and members", "/selling/customers"],
  ["Membership rules", "/selling/membership"],
  ["Sales reports", "/selling/reports"],
  ["Orders", "/selling/orders"],
  ["Shipments", "/selling/shipments"],
  ["Tax invoices", "/selling/tax-invoices"],
];
const SELLING_PLACEHOLDER = SELLING_CHILDREN.find(([, href]) => !existsSync(join(fileURLToPath(new URL("..", import.meta.url)), "app", "(console)", ...href.slice(1).split("/"), "page.tsx")));
const FULFIL_CONTROLS = /^(Create shipment|Pack and invoice|Pick|Mark picked|Pack|Dispatch)/;

/** Opens the placeholder Selling page (skips the check once every child is built). */
async function expectSellingPlaceholder(p: Page) {
  if (!SELLING_PLACEHOLDER) return;
  const [title, href] = SELLING_PLACEHOLDER;
  await p.goto(href);
  await expect(p.getByRole("main").getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(p.getByRole("main").getByText("This Selling screen is being built.")).toBeVisible();
}

// Copied from AREAS in access.ts, by role, as the user should see it.
const VISIBLE: Record<DemoUser, readonly Area[]> = {
  Sujith: AREA_LINKS,
  "Aditi Rao": ["Today", "Needs attention", "Buying", "Stock", "Warehouse", "Making", "Reports", "Settings"],
  "Kabir Menon": ["Today", "Needs attention", "Buying", "Making", "Settings"],
  "Meera Iyer": ["Today", "Needs attention", "Buying", "Stock", "Warehouse", "Making", "Settings"],
  "Farah Khan": ["Today", "Needs attention", "Buying", "Stock", "Selling", "Money", "Reports", "Settings"],
  "Rajesh Patil": ["Today", "Needs attention", "Buying", "Stock", "Warehouse", "Selling", "Settings"],
  "Priya Nair": ["Today", "Needs attention", "Stock", "Selling", "Settings"],
  "Neha Kulkarni": ["Today", "Needs attention", "Stock", "Selling", "Settings"],
  "Anil Mehta": ["Today", "Needs attention", "Buying", "Stock", "Warehouse", "Selling", "Money", "Reports", "Settings"],
};

/** One action the role may take and one it may not, each on a real screen. */
const CHECKS: Record<DemoUser, { allowed: (p: Page) => Promise<void>; denied: (p: Page) => Promise<void> }> = {
  Sujith: {
    // Founder changes the price on a sent order.
    allowed: async (p) => {
      await p.goto("/buying/purchase-orders/edit?id=po-in-000218");
      await expect(p.getByRole("main").getByLabel("Rate, line 1")).toBeEnabled();
    },
    // The designer's step of a sample is the designer's alone.
    denied: async (p) => {
      await p.goto("/buying/samples/view?id=smp-002");
      await expect(p.getByRole("main").getByRole("heading", { level: 2, name: "Designer approval" })).toBeVisible();
      await expect(p.getByRole("main").getByRole("button", { name: "Approve as designer" })).toHaveCount(0);
    },
  },
  "Aditi Rao": {
    allowed: async (p) => {
      await p.goto("/buying/suppliers/view?id=sup-metro");
      await expect(p.getByRole("main").getByRole("button", { name: "Put on hold" })).toBeVisible();
    },
    denied: async (p) => {
      await p.goto("/buying/purchase-orders/edit?id=po-in-000218");
      await expect(p.getByRole("main").getByLabel("Quantity, line 1")).toBeEnabled();
      await expect(p.getByRole("main").getByLabel("Rate, line 1")).toBeDisabled();
    },
  },
  "Kabir Menon": {
    allowed: async (p) => {
      await p.goto("/buying/samples/view?id=smp-002");
      await expect(p.getByRole("main").getByRole("button", { name: "Approve as designer" })).toBeVisible();
    },
    denied: async (p) => {
      await p.goto("/buying/purchase-orders/new");
      await expect(p.getByRole("main").getByText(READ_ONLY)).toBeVisible();
      await expect(p.getByRole("main").getByRole("button", { name: "Save and send" })).toHaveCount(0);
    },
  },
  "Meera Iyer": {
    allowed: async (p) => {
      await p.goto("/buying/requisitions/new");
      await expect(p.getByRole("main").getByRole("button", { name: "Send to sourcing for approval" })).toBeVisible();
    },
    denied: async (p) => {
      await p.goto("/buying/receipts/new?po=po-in-000211");
      await expect(p.getByRole("main").getByText(READ_ONLY)).toBeVisible();
      await expect(p.getByRole("main").getByRole("button", { name: "Post this receipt" })).toHaveCount(0);
    },
  },
  "Farah Khan": {
    allowed: async (p) => {
      await p.goto("/buying/invoices/view?id=inv-000001");
      await expect(p.getByRole("main").getByRole("button", { name: "Approve and accept the difference" })).toBeVisible();
    },
    denied: async (p) => {
      await p.goto("/buying/suppliers/view?id=sup-metro");
      await expect(p.getByRole("main").getByRole("heading", { level: 1 })).toContainText("Metro Trims");
      await expect(p.getByRole("main").getByRole("button", { name: "Put on hold" })).toHaveCount(0);
    },
  },
  "Rajesh Patil": {
    allowed: async (p) => {
      await p.goto("/buying/receipts/new?po=po-in-000211");
      await expect(p.getByRole("main").getByRole("button", { name: "Post this receipt" })).toBeVisible();
    },
    denied: async (p) => {
      await p.goto("/buying/invoices/view?id=inv-000001");
      await expect(p.getByRole("main").getByRole("heading", { level: 2, name: "120 m billed that we cannot match" })).toBeVisible();
      await expect(p.getByRole("main").getByRole("button", { name: "Approve and accept the difference" })).toHaveCount(0);
    },
  },
  "Priya Nair": {
    // Store managers may reset the demo data (demo.reset), like every working role.
    allowed: async (p) => {
      await p.goto("/settings");
      await expect(p.getByRole("main").getByRole("button", { name: "Reset demo data" })).toBeVisible();
    },
    // Buying is not in the store manager's areas.
    denied: async (p) => {
      await p.goto("/buying/purchase-orders");
      await expect(p.getByRole("main").getByText("You don't have access to Buying.")).toBeVisible();
      await expect(p.getByRole("main").getByRole("searchbox", { name: "Search purchase orders" })).toHaveCount(0);
    },
  },
  "Neha Kulkarni": {
    // Selling is in support's areas; support may update a delivery (shipment.update) but has no fulfil controls,
    // and may reset the demo data (demo.reset).
    allowed: async (p) => {
      await expectSellingPlaceholder(p);
      await p.goto("/selling/shipments");
      await expect(p.getByRole("main").getByRole("heading", { level: 1, name: "Shipments" })).toBeVisible();
      await expect(p.getByRole("main").getByRole("button", { name: FULFIL_CONTROLS })).toHaveCount(0);
      await p.goto("/selling/shipments/view?id=shp-seed-10");
      await expect(p.getByRole("main").getByRole("button", { name: "Out for delivery" })).toBeVisible();
      await expect(p.getByRole("main").getByRole("button", { name: FULFIL_CONTROLS })).toHaveCount(0);
      await p.goto("/settings");
      await expect(p.getByRole("main").getByRole("button", { name: "Reset demo data" })).toBeVisible();
    },
    // Buying is not in support's areas.
    denied: async (p) => {
      await p.goto("/buying/purchase-orders");
      await expect(p.getByRole("main").getByText("You don't have access to Buying.")).toBeVisible();
      await expect(p.getByRole("main").getByRole("searchbox", { name: "Search purchase orders" })).toHaveCount(0);
    },
  },
  "Anil Mehta": {
    allowed: async (p) => {
      await p.goto("/buying/reports");
      await expect(p.getByRole("main").getByRole("button", { name: "Download as CSV" })).toBeVisible();
    },
    denied: async (p) => {
      await p.goto("/settings");
      await expect(p.getByRole("main").getByText("Your role cannot reset the demo data.")).toBeVisible();
      await expect(p.getByRole("main").getByRole("button", { name: "Reset demo data" })).toHaveCount(0);
    },
  },
};

async function topLevelAreas(page: Page): Promise<string[]> {
  await page.goto("/today");
  const sidebar = page.getByRole("navigation", { name: "Main" });
  await expect(sidebar.getByRole("link", { name: /^Today/ })).toBeVisible();
  const names = await sidebar.getByRole("link").allInnerTexts();
  return names.map((n) => n.replace(/\s*\d+$/, "").trim()).filter((n) => (AREA_LINKS as readonly string[]).includes(n));
}

for (const name of Object.keys(ACCOUNTS) as DemoUser[]) {
  test(`${name} (${ACCOUNTS[name].role}): the menu shows exactly the role's areas; one allowed and one denied action`, async ({ page }) => {
    await signInAs(page, name);
    expect(await topLevelAreas(page)).toEqual(VISIBLE[name]);
    await CHECKS[name].allowed(page);
    await CHECKS[name].denied(page);
  });
}

test("the auditor sees PO-IN-000212 but cannot change it", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Anil Mehta");
  await page.goto("/buying/purchase-orders/view?id=po-in-000212");
  await expect(main.getByRole("heading", { level: 1, name: "Single jersey 180 gsm in Ember from Shree Textiles Surat" })).toBeVisible();
  await expect(main.getByRole("row", { name: /1,200 m 1,080 m/ })).toBeVisible();
  await expect(main.getByRole("heading", { level: 2, name: "History" })).toBeVisible();
  for (const label of ["Change this order", "Ask for a credit note", "Record a delivery"]) await expect(main.getByRole("link", { name: label })).toHaveCount(0);
  for (const label of ["Cancel the remainder", "Accept the short delivery", "More"]) await expect(main.getByRole("button", { name: label })).toHaveCount(0);

  // Going straight to the edit page gives the read-only notice, not a form.
  await page.goto("/buying/purchase-orders/edit?id=po-in-000212");
  await expect(main.getByText(READ_ONLY)).toBeVisible();
  await expect(main.getByRole("button", { name: "Save changes" })).toHaveCount(0);
});

test("a designer who opens /money directly gets the access page", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Kabir Menon");
  await page.goto("/money");
  await expect(main.getByText("You don't have access to Money.")).toBeVisible();
  await main.getByRole("link", { name: "Go to Today" }).click();
  await expect(page).toHaveURL(/\/today\/?$/);
  // Same for a Buying sub-page that belongs to Reports.
  await page.goto("/buying/reports");
  await expect(main.getByText("You don't have access to Reports.")).toBeVisible();
});

test("Settings → Roles shows the access matrix", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Meera Iyer");
  await page.goto("/settings");
  await main.getByRole("link", { name: /roles/i }).first().click();
  await expect(page).toHaveURL(/\/settings\/roles\/?$/);
  await expect(main.getByRole("heading", { level: 1, name: "Roles and permissions" })).toBeVisible();

  const matrix = main.getByRole("table", { name: "Which role can do which action" });
  for (const role of ["Founder", "Sourcing", "Designer", "Quality control", "Finance", "Warehouse", "Store manager", "Customer service", "Auditor"]) {
    await expect(matrix.getByRole("columnheader", { name: role, exact: true })).toBeVisible();
  }
  const price = matrix.getByRole("row").filter({ hasText: "Change a price after the order is sent" });
  await expect(price.getByRole("img", { name: "Founder can" })).toHaveCount(1);
  await expect(price.getByRole("img", { name: /can$/ })).toHaveCount(1);
  await expect(price.getByText("Sourcing cannot")).toHaveCount(1);

  const receive = matrix.getByRole("row").filter({ hasText: "Record and post a delivery" });
  for (const r of ["Founder", "Sourcing", "Warehouse"]) await expect(receive.getByRole("img", { name: `${r} can` })).toHaveCount(1);
  for (const r of ["Designer", "Quality control", "Finance", "Store manager", "Customer service", "Auditor"]) await expect(receive.getByText(`${r} cannot`)).toHaveCount(1);
});

test("the founder adds a person, changes their role, and the new person signs in with that role", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  await page.goto("/settings/users");
  await expect(main.getByRole("heading", { level: 1, name: "Users" })).toBeVisible();

  await main.getByRole("button", { name: "Add a person" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a person" });
  // An email already in use is refused.
  await dialog.getByLabel("Name").fill("Kiran Rao");
  await dialog.getByLabel("Email").fill("ADITI@enzi.example");
  await dialog.getByLabel("Demo password").fill("kiran-demo");
  await dialog.getByRole("button", { name: "Add this person" }).click();
  await expect(dialog.getByText("Someone already uses this email.")).toBeVisible();

  await dialog.getByLabel("Email").fill("kiran@enzi.example");
  await pick(page, dialog.getByRole("combobox", { name: "Role" }), "Warehouse");
  await dialog.getByRole("button", { name: "Add this person" }).click();
  await expect(dialog).toBeHidden();
  const row = main.getByRole("row").filter({ hasText: "Kiran Rao" });
  await expect(row).toContainText("kiran@enzi.example");

  // Change her role to Finance.
  await pick(page, main.getByRole("combobox", { name: "Role for Kiran Rao" }), "Finance");
  await expect(page.getByText("Kiran Rao is now Finance.")).toBeVisible();
  await page.reload();
  await expect(main.getByRole("combobox", { name: "Role for Kiran Rao" })).toHaveText("Finance");

  // She signs in with her password and sees what Finance sees.
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in\/?$/);
  await expect(page.getByRole("region", { name: "Try a demo account" }).getByRole("button", { name: "Sign in as Kiran Rao, Finance" })).toBeVisible();
  await signInWithPassword(page, "kiran@enzi.example", "kiran-demo");
  await expect(page).toHaveURL(/\/today\/?$/);
  await expect(userCard(page)).toHaveAccessibleName(/^Signed in as Kiran Rao\./);
  expect(await topLevelAreas(page)).toEqual(VISIBLE["Farah Khan"]);
  await page.goto("/buying/invoices/view?id=inv-000001");
  await expect(main.getByRole("button", { name: "Approve and accept the difference" })).toBeVisible();
});

test("the last active founder cannot be demoted", async ({ page }) => {
  await signInAs(page, "Sujith");
  await page.goto("/settings/users");
  await pick(page, page.getByRole("main").getByRole("combobox", { name: "Role for Sujith" }), "Sourcing");
  await expect(page.getByText("At least one active founder has to stay.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("main").getByRole("combobox", { name: "Role for Sujith" })).toHaveText("Founder");
});

// S3.1.1: the support role and Selling.
test("Neha signs in with support-demo; a wrong password is refused", async ({ page }) => {
  await signInWithPassword(page, "neha@enzi.example", "support-dem0");
  await expect(page.getByRole("main").getByText("That email and password do not match.")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\/?$/);
  await signInWithPassword(page, "NEHA@enzi.example", "support-demo");
  await expect(page).toHaveURL(/\/today\/?$/);
  await expect(userCard(page)).toHaveAccessibleName(/^Signed in as Neha Kulkarni\./);
});

test("Selling: the auditor reads a placeholder, shipments and the tax invoice register read-only; the designer gets the access page", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Anil Mehta");
  await expectSellingPlaceholder(page);
  // The real shipments list and a shipped parcel (S3.3.4): readable, with nothing to update or fulfil.
  await page.goto("/selling/shipments");
  await expect(main.getByRole("heading", { level: 1, name: "Shipments" })).toBeVisible();
  await expect(main.getByText("You don't have access to Selling.")).toHaveCount(0);
  await expect(main.getByRole("button", { name: FULFIL_CONTROLS })).toHaveCount(0);
  await page.goto("/selling/shipments/view?id=shp-seed-10");
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(main.getByRole("button", { name: /Out for delivery|Delivered|Not delivered/ })).toHaveCount(0);
  await expect(main.getByRole("button", { name: FULFIL_CONTROLS })).toHaveCount(0);
  // The real register (S3.2.6): readable, with nothing to issue or change.
  await page.goto("/selling/tax-invoices");
  await expect(main.getByRole("heading", { level: 1, name: "Tax invoices" })).toBeVisible();
  await expect(main.getByText("You don't have access to Selling.")).toHaveCount(0);
  await expect(main.getByRole("button", { name: /issue|edit|change|new|cancel|delete/i })).toHaveCount(0);
  await expect(main.getByRole("link", { name: /issue|edit|change|new/i })).toHaveCount(0);

  await page.goto("/sign-in");
  await signInAs(page, "Kabir Menon");
  await page.goto("/selling/orders");
  await expect(main.getByText("You don't have access to Selling.")).toBeVisible();
});
