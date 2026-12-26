import { type Page } from "@playwright/test";
import { expect, pick, signInAs, switchTo, test, type DemoUser } from "./flow";
import { makingUrl } from "./making";

// Plan Phase 5 S5.19: the factory scorecard (S5.16), the four Making attention kinds and who gets them (S5.17), global search
// over tech packs, production orders and inspections (S5.18), and the audit trail on a Making store (ADR-043).

const ITEMS = {
  techpack: "Tech pack TP-000004 v1 is waiting for your approval",
  late: /PRD-000001 is running late: .*stitch/,
  due: "Mill inspection INS-000007 is due",
  reinspect: "INS-000004 failed and went to rework: re-inspect",
} as const;

const item = (page: Page, title: string | RegExp) => page.getByRole("main").getByRole("link").filter({ hasText: title });

test("the factory scorecard lists Kavya then Lanka, worst first pass first", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/making/factories");
  await expect(main.getByRole("heading", { level: 1, name: "Factory scorecard" })).toBeVisible();
  const rows = main.getByRole("table", { name: "Factory scorecard" }).locator("tbody tr");
  await expect(rows).toHaveCount(2);
  // Kavya: 3 orders, PRD-000002 passed first time, PRD-000003 failed round 1 → 50.0 %. Lanka: 1 order, passed → 100.0 %.
  await expect(rows.nth(0).getByRole("cell")).toHaveText(["Kavya Apparels Tiruppur", "3", /^(\d+\.\d%|—)$/, "50.0%", /^(\d+\.\d%|—)$/, /^(\d+\.\d%|—)$/, /^(\d+\.\d%|—)$/, /^\d+(\.\d)?$/, "0"]); // the last cell is Late actions (E32.7)
  await expect(rows.nth(1).getByRole("cell").nth(0)).toHaveText("Lanka Knit Works Colombo");
  await expect(rows.nth(1).getByRole("cell").nth(1)).toHaveText("1");
  await expect(rows.nth(1).getByRole("cell").nth(3)).toHaveText("100.0%");
  await rows.nth(0).getByRole("link", { name: "Kavya Apparels Tiruppur" }).click();
  await expect(page).toHaveURL(/\/making\/?$/);
});

test("Needs attention: the founder sees the four Making kinds with their owners; the Who filter gives each person only their own", async ({ page }) => {
  test.setTimeout(150_000);
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  await page.goto("/needs-attention");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/things need someone$/);
  const owners: [string | RegExp, string, string][] = [
    [ITEMS.techpack, "Tech pack to approve", "Sujith"],
    [ITEMS.late, "Production late", "Aditi Rao"],
    [ITEMS.due, "Inspection due", "Meera Iyer"],
    [ITEMS.reinspect, "Re-inspect", "Meera Iyer"],
  ];
  for (const [title, pill, owner] of owners) {
    await expect(item(page, title)).toHaveCount(1);
    await expect(item(page, title)).toContainText(pill);
    await expect(item(page, title)).toContainText(` · ${owner}`);
  }
  // The kind filter narrows to one Making kind.
  await pick(page, "What", "Tech packs to approve");
  await expect(item(page, ITEMS.techpack)).toHaveCount(1);
  await expect(item(page, ITEMS.late)).toHaveCount(0);
  await expect(item(page, ITEMS.due)).toHaveCount(0);

  // Needs attention lists everyone's items; the Who filter shows each person's own.
  const owns = async (who: DemoUser, mine: (keyof typeof ITEMS)[]) => {
    await pick(page, "Who", who);
    for (const k of Object.keys(ITEMS) as (keyof typeof ITEMS)[]) await expect(item(page, ITEMS[k])).toHaveCount(mine.includes(k) ? 1 : 0);
  };
  await pick(page, "What", "Everything");
  await owns("Sujith", ["techpack"]);
  await owns("Aditi Rao", ["late"]);
  await owns("Meera Iyer", ["due", "reinspect"]);
  await owns("Kabir Menon", []);
});

test("global search finds TP-, PRD- and INS- numbers and a style name, and opens the record; a user without Making gets none", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Sujith");
  const search = page.getByRole("searchbox", { name: /^Search/ });
  const results = page.getByRole("listbox", { name: "Search results" });
  const cases: [string, string, RegExp][] = [
    ["TP-000002", "TP-000002", /\/making\/tech-packs\/view\/?\?id=tp-pace-tee-v2$/],
    ["PRD-000003", "PRD-000003", /\/making\/production-orders\/view\/?\?id=prd-000003$/],
    ["INS-000003", "INS-000003", /\/making\/inspections\/view\/?\?id=ins-000003$/],
    ["Shift Hoodie", "TP-000004", /\/making\/tech-packs\/view\/?\?id=tp-shift-hoodie-v1$/],
  ];
  for (const [query, number, url] of cases) {
    await search.fill(query);
    const option = results.getByRole("option").filter({ hasText: number });
    await expect(option.first()).toBeVisible();
    await option.first().click();
    await expect(page).toHaveURL(url);
    await expect(main.getByText(number, { exact: false }).first()).toBeVisible();
  }

  // Warehouse cannot see Making: the same numbers find nothing.
  await switchTo(page, "Rajesh Patil");
  for (const query of ["TP-000001", "PRD-000001", "INS-000001"]) {
    await search.fill(query);
    await expect(page.getByText(`Nothing matches “${query}”`, { exact: false })).toBeVisible();
    await expect(results.getByRole("option").filter({ hasText: query })).toHaveCount(0);
  }
  // An empty query lists nothing.
  await search.fill("");
  await expect(results.getByRole("option")).toHaveCount(0);
});

test("the designer's send for approval is in Settings › Audit trail for the founder; the designer cannot open the trail", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Kabir Menon");
  await page.goto(makingUrl("tech-packs", "tp-pace-tee-v2"));
  await main.getByRole("button", { name: "Send for approval" }).click();
  await expect(main.getByText("Waiting for the founder to approve or send it back.")).toBeVisible();
  await page.goto("/settings/audit");
  await expect(main.getByText("You cannot open the audit trail.")).toBeVisible();

  await switchTo(page, "Sujith");
  const statusItem = page.getByRole("listitem").filter({ hasText: /^status: / });
  const row = main.getByRole("row").filter({ hasText: "tech-packs" }).filter({ hasText: "tp-pace-tee-v2" }).filter({ has: statusItem });
  await expect(row).toHaveCount(1);
  await expect(row.getByRole("listitem").filter({ hasText: /^status: / })).toHaveText(/^status: .*draft.* → .*in-review/);
  await expect(row).toContainText("Kabir Menon");
});
