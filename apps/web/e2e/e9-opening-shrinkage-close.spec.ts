import { expect, pick, signInAs, switchTo, test } from "./flow";
import { checklistRows, fillOpening, OPENING_R1, postNewEvents } from "./money";

// Epic E9 (docs/bmad/epics/e9-opening-shrinkage-close.md §6 E9.3 AC 4-5): opening balances for ENZI India, a damaged stock
// adjustment at a store posting to 5300 Stock shrinkage, and November 2026 closed from the month close checklist.

const IN_NOV = "co-in-2026-08";
const CHECKLIST = `/money/periods/view?id=${IN_NOV}`;
const UNBALANCED = OPENING_R1.filter((r) => r.code !== "3100"); // the R1 example before 3100 Retained earnings is added
// The R1.5 refusal; the page lists each sentence as its own item.
const R1_5 = ["Debits ₹12,50,000.00 and credits ₹13,00,000.00 differ by ₹50,000.00.", "Opening balances must balance."];

test("E9 happy path: opening balances, a damaged adjustment posts to 5300 with its store, and November closes from the checklist", async ({ page }) => {
  test.setTimeout(300_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  // 1. November India's checklist: opening balances are To do, so Close period is disabled.
  await page.goto(CHECKLIST);
  await expect(main.getByRole("heading", { level: 1, name: "Month close: Nov 2026" })).toBeVisible();
  await expect(main.getByText("ENZI India · 2026-11-01 to 2026-11-30")).toBeVisible();
  const openingRow = checklistRows(main).filter({ hasText: "Opening balances are posted" });
  await expect(openingRow).toContainText("To do");
  await expect(openingRow).toContainText("The opening balances are not posted yet.");
  await expect(main.getByRole("button", { name: "Close period" })).toBeDisabled();

  // 2. Its link opens the book's opening balances; the R1 example is refused until it balances, then posts 5 lines.
  await openingRow.getByRole("link", { name: "Opening balances" }).click();
  await expect(page).toHaveURL(/\/money\/books\/opening\/?\?id=co-in$/);
  await expect(main.getByRole("heading", { level: 1, name: "Opening balances" })).toBeVisible();
  await fillOpening(page, UNBALANCED);
  const totals = main.getByRole("group", { name: "Opening totals" });
  await expect(totals).toContainText("Total debits ₹12,50,000.00");
  await expect(totals).toContainText("Total credits ₹13,00,000.00");
  await expect(totals).toContainText("Difference ₹50,000.00");
  await main.getByRole("button", { name: "Post opening balances" }).click();
  await expect(main.getByRole("alert", { name: "Opening balance problems" }).getByRole("listitem")).toHaveText(R1_5);
  await fillOpening(page, OPENING_R1.filter((r) => r.code === "3100"));
  await expect(totals).toContainText("Difference ₹0.00");
  await main.getByRole("button", { name: "Post opening balances" }).click();
  await expect(main.getByText(/^Posted as JE-IN-/)).toBeVisible();
  const posted = main.getByRole("table", { name: "Posted opening balances" });
  await expect(posted.getByRole("row")).toHaveCount(6); // header + 5 lines
  for (const code of ["1100", "1300", "2000", "3000", "3100"]) await expect(posted.getByRole("row").filter({ hasText: code })).toHaveCount(1);

  // 3. A stock user writes off 2 damaged pieces at the Bandra store.
  await switchTo(page, "Aditi Rao");
  await page.goto("/stock/adjustments/new");
  await expect(main.getByRole("heading", { level: 1, name: "New adjustment" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Reason" })).toHaveText("Damaged");
  await pick(page, "SKU", "ENZ-SS27-PACE-TEE-EMBER-M");
  await pick(page, "Place", "Mumbai Bandra store");
  await main.getByLabel("Pieces (+ or -)").fill("-2");
  await main.getByRole("button", { name: "Post adjustment" }).click();
  await expect(page).toHaveURL(/\/stock\/adjustments\/view\/?\?id=/);
  const adjId = new URL(page.url()).searchParams.get("id")!;

  // 4. Finance posts new events: the adjustment becomes a journal on 5300 Stock shrinkage, tagged with the store.
  await switchTo(page, "Farah Khan");
  await postNewEvents(page);
  await page.goto("/money/journals");
  await main.getByRole("searchbox", { name: "Search the table" }).fill(`Stock adjustment ${adjId}`);
  const journalRow = main.getByRole("table", { name: "Posted journals, newest first" }).getByRole("row").filter({ hasText: `Stock adjustment ${adjId}` });
  await expect(journalRow).toHaveCount(1);
  await journalRow.getByRole("link", { name: /^JE-/ }).click();
  const lines = main.getByRole("table", { name: "Journal lines" });
  const shrinkage = lines.getByRole("row").filter({ hasText: "5300 Stock shrinkage" });
  await expect(shrinkage).toHaveCount(1);
  await expect(shrinkage).toContainText("Mumbai Bandra store");
  await expect(lines.getByRole("row").filter({ hasText: "1300 " })).toHaveCount(1);

  // 5. Back on the checklist: the opening row is Done, every row is Done, and Close period closes November.
  await page.goto(CHECKLIST);
  await expect(main.getByRole("list", { name: "Close checklist" })).toBeVisible();
  await expect(openingRow).toContainText("Done");
  await expect(checklistRows(main)).toHaveCount(7);
  await expect(checklistRows(main).filter({ hasText: /^To do/ })).toHaveCount(0);
  await expect(main.getByText("Nothing stops this period from closing.")).toBeVisible();
  await main.getByRole("button", { name: "Close period" }).click();
  await expect(main.getByText(/^Closed by Farah Khan, /)).toBeVisible();
  await expect(main.getByText("Closed", { exact: true })).toBeVisible();
  await main.getByRole("link", { name: "Back to periods" }).click();
  const row = main.getByRole("row").filter({ hasText: IN_NOV });
  await expect(row).toContainText("Closed");
  await expect(row.getByRole("link", { name: "Checklist", exact: true })).toHaveCount(0);
});

test("E9 refusals: an unbalanced opening, Close disabled while a row is To do, and no Checklist or opening form for other roles", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  // The unbalanced R1 example is refused with the R1.5 sentence and nothing posts.
  await page.goto("/money/books/opening?id=co-in");
  await expect(main.getByRole("heading", { level: 1, name: "Opening balances" })).toBeVisible();
  await fillOpening(page, UNBALANCED);
  await main.getByRole("button", { name: "Post opening balances" }).click();
  await expect(main.getByRole("alert", { name: "Opening balance problems" }).getByRole("listitem")).toHaveText(R1_5);
  await expect(main.getByText(/^Posted as JE-/)).toHaveCount(0);

  // Close period stays disabled while any row is To do, even after Check again.
  await page.goto(CHECKLIST);
  await expect(main.getByRole("list", { name: "Close checklist" })).toBeVisible();
  await expect(checklistRows(main).filter({ hasText: "Opening balances are posted" })).toContainText("To do");
  await expect(main.getByRole("button", { name: "Close period" })).toBeDisabled();
  await main.getByRole("button", { name: "Check again" }).click();
  await expect(main.getByRole("list", { name: "Close checklist" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Close period" })).toBeDisabled();

  // An auditor reads Money but sees no Checklist link and cannot post opening balances.
  await switchTo(page, "Anil Mehta");
  await page.goto("/money/periods");
  await expect(main.getByRole("row").filter({ hasText: IN_NOV })).toContainText("Open");
  await expect(main.getByRole("link", { name: "Checklist", exact: true })).toHaveCount(0);
  await page.goto("/money/books/opening?id=co-in");
  await expect(main.getByText("Only finance or the founder can post opening balances.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Post opening balances" })).toHaveCount(0);

  // A store user has no Money access at all: no Checklist link, no opening form.
  await switchTo(page, "Priya Nair");
  await page.goto("/money/periods");
  await expect(main.getByText("You don't have access to Money.")).toBeVisible();
  await expect(main.getByRole("link", { name: "Checklist", exact: true })).toHaveCount(0);
  await page.goto("/money/books/opening?id=co-in");
  await expect(main.getByText("You don't have access to Money.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Post opening balances" })).toHaveCount(0);
});
