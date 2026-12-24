import { type Page } from "@playwright/test";
import { expect, localDate, pick, signInAs, test } from "./flow";
import { amountOf, checklistRows, fillStable, openChecklist, postNewEvents, postOpeningBalances } from "./money";

// Plan S6.24 (Money e2e), flows 4–5: a landed cost on a Singapore receipt changes the stock value; the seeded customs transfer
// posts intercompany journals flagged placeholder until the adviser's markup is confirmed.
// The app has no control that makes a new customs transfer (owner change SG → IN), so flow 5 uses the seeded one.
// E9.5: closing goes through the month close checklist page (/money/periods/view?id=), which needs the book's opening balances (E9.4).

/** The three figures of the "GL inventory against stock value" card for the Singapore book, in SGD. */
async function stockFigures(page: Page) {
  const main = page.getByRole("main");
  await page.goto("/money/landed-costs");
  const card = main.getByRole("region", { name: "Stock value" });
  await expect(card.getByRole("combobox", { name: "Book" })).toHaveText("ENZI Singapore");
  const figure = async (label: string) => {
    const p = card.locator("p").filter({ hasText: new RegExp(`^${label}`) });
    await expect(p).toBeVisible();
    return amountOf((await p.locator("strong").textContent())!);
  };
  return { gl: await figure("GL inventory \\("), stock: await figure("Stock value:"), difference: await figure("Difference:") };
}

test("4. a landed cost written and posted on the SG receipt GRN-000019 raises the Singapore stock value and the GL inventory", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");

  const before = await stockFigures(page);
  expect(before.stock).toBeGreaterThan(0);
  const paceTee = main.getByRole("table", { name: "Stock value by SKU" }).getByRole("row").filter({ hasText: "Pace Tee · Ember · M" });
  const teeBefore = amountOf((await paceTee.getByRole("cell").nth(3).textContent())!);

  // Start from the receipt picker: GRN-000012 already has LC-000002, so only receipts without one are offered.
  await main.getByRole("link", { name: "New landed cost" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Which receipt is this for?" })).toBeVisible();
  const picker = main.getByRole("combobox", { name: "Posted receipt" });
  await expect(async () => {
    await picker.click();
    await expect(page.getByRole("option", { name: /^GRN-000019/ })).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await expect(page.getByRole("option", { name: /^GRN-000012/ })).toHaveCount(0);
  await expect(page.getByRole("option", { name: /^GRN-000014/ })).toHaveCount(0);
  await page.getByRole("option", { name: /^GRN-000019/ }).click();
  await expect(page).toHaveURL(/\/money\/landed-costs\/new\/?\?receipt=rcp-000019$/);
  await expect(main.getByRole("heading", { level: 1, name: "New landed cost" })).toBeVisible();
  await expect(main.getByText(/^For GRN-000019 · PO-SG-000011/)).toBeVisible();

  // Freight only, paid by Singapore in USD, shared by weight; drop the default duty row (paid in India).
  await main.getByRole("button", { name: "Remove" }).nth(1).click();
  await expect(main.getByRole("button", { name: "Remove" })).toHaveCount(1);
  await expect(main.getByRole("combobox", { name: "Paid by" })).toHaveText("ENZI Singapore");
  // A negative charge is refused and nothing is saved.
  await fillStable(main.getByLabel("Amount 1"), "-5");
  await main.getByRole("button", { name: "Save as draft" }).click();
  await expect(main.getByRole("alert").first()).toBeVisible();
  await expect(page).toHaveURL(/\/money\/landed-costs\/new/);
  await fillStable(main.getByLabel("Amount 1"), "200");
  await fillStable(main.getByLabel(/\(kg\)$/), "120");
  await expect(main.getByRole("table", { name: "Allocation by SKU" })).toContainText("Pace Tee");
  await main.getByRole("button", { name: "Save as draft" }).click();
  await expect(page).toHaveURL(/\/money\/landed-costs\/view\/?\?id=/);
  const number = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  expect(number).toMatch(/^LC-\d{6}$/);
  const post = main.getByRole("button", { name: "Post to the books" });

  // An unsaved change blocks posting until it is saved.
  await fillStable(main.getByLabel("Amount 1"), "250");
  await expect(main.getByText("Save your changes before posting.")).toBeVisible();
  await expect(post).toBeDisabled();
  await fillStable(main.getByLabel("Amount 1"), "200");
  await expect(post).toBeEnabled();

  await post.click();
  await expect(main.getByText("Posted", { exact: true })).toBeVisible();
  await expect(main.getByRole("heading", { level: 2, name: "Journals" })).toBeVisible();
  await expect(main.getByRole("link", { name: /^JE-SG-2627-\d{6}$/ })).toBeVisible();
  // Posted is read-only.
  await expect(main.getByRole("button", { name: "Save as draft" })).toHaveCount(0);
  await expect(main.getByLabel("Amount 1")).toBeDisabled();

  const after = await stockFigures(page);
  await expect(main.getByRole("row").filter({ hasText: number })).toContainText("Posted");
  expect(after.stock).toBeGreaterThan(before.stock);
  expect(after.gl).toBeGreaterThan(before.gl);
  expect(amountOf((await paceTee.getByRole("cell").nth(3).textContent())!)).toBeGreaterThan(teeBefore);

  // The receipt now has a landed cost, so a second one is refused.
  await page.goto("/money/landed-costs/new?receipt=rcp-000019");
  await expect(main.getByRole("heading", { name: "New landed cost" })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Back to landed cost" })).toBeVisible();
});

test("5. customs transfer: both intercompany journals are flagged placeholder until finance records the adviser's markup", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  await signInAs(page, "Farah Khan");
  await postNewEvents(page);

  await page.goto("/money/intercompany");
  await expect(main.getByRole("heading", { level: 1, name: "Intercompany" })).toBeVisible();
  await expect(main.getByText("Placeholder – adviser to confirm")).toBeVisible();
  const transfer = main.getByRole("table", { name: "Customs transfers" }).getByRole("row").filter({ hasText: "Cotton twill 240 gsm" });
  const sgLink = transfer.getByRole("link", { name: /^JE-SG-2627-/ });
  const inLink = transfer.getByRole("link", { name: /^JE-IN-2627-/ });
  await expect(sgLink).toBeVisible();
  await expect(inLink).toBeVisible();
  const sgJournal = (await sgLink.textContent())!.trim();
  const inJournal = (await inLink.textContent())!.trim();
  // India owes Singapore: both balances move.
  const balances = main.getByRole("table", { name: "Intercompany balances" });
  await expect(balances.getByRole("row").filter({ hasText: "1250 IC receivable" })).not.toContainText("SGD 0.00");
  await expect(balances.getByRole("row").filter({ hasText: "2500 IC payable" })).not.toContainText("INR 0.00");

  for (const n of [sgJournal, inJournal]) {
    await page.goto(`/money/journals/view?id=${n}`);
    await expect(main.getByRole("heading", { level: 1, name: n })).toBeVisible();
    await expect(main.getByText("Basis", { exact: true })).toBeVisible();
    await expect(main.getByText("Placeholder", { exact: true })).toBeVisible();
  }

  // Not yet confirmed: December's close lists the placeholder journal among its blockers.
  const decBlockers = async () => {
    const checklist = await openChecklist(page, "co-sg-2026-09");
    const text = (await checklist.getByRole("list", { name: "Close checklist" }).textContent())!;
    await checklist.getByRole("link", { name: "Back to periods" }).click();
    await expect(page).toHaveURL(/\/money\/periods\/?$/);
    return text;
  };
  expect(await decBlockers()).toContain("1 journal uses a setting the adviser has not confirmed.");

  // Confirm with the adviser: a future date is refused, today's is recorded.
  await page.goto("/money/intercompany");
  await main.getByRole("button", { name: "Confirm with adviser" }).click();
  const dialog = page.getByRole("dialog", { name: "Confirm the transfer markup" });
  await expect(dialog.getByLabel("Markup %")).toHaveValue("10");
  await expect(dialog.getByLabel("Confirmed on")).toHaveValue(localDate(0));
  await dialog.getByLabel("Note (who confirmed)").fill("Sathguru, by email");
  await dialog.getByLabel("Confirmed on").fill(localDate(1));
  await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("The confirmation date cannot be in the future.");
  await dialog.getByLabel("Confirmed on").fill(localDate(0));
  await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByText("Placeholder – adviser to confirm")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Confirm with adviser" })).toHaveCount(0);

  // Both books carry the confirmed markup; the import IGST setting is still a placeholder.
  for (const book of ["ENZI Singapore", "ENZI India"]) {
    await page.goto("/money/books");
    await main.getByRole("link", { name: book }).click();
    await expect(main.getByRole("heading", { level: 1, name: book })).toBeVisible();
    const settings = main.getByRole("table", { name: "Book settings" });
    await expect(settings.getByRole("row").filter({ hasText: "Transfer markup %" })).toContainText("Confirmed");
    await expect(settings.getByRole("row").filter({ hasText: "Import IGST recoverable" })).toContainText("Placeholder");
  }

  // Journals already posted keep their flag, but no longer block the close.
  await page.goto(`/money/journals/view?id=${sgJournal}`);
  await expect(main.getByText("Placeholder", { exact: true })).toBeVisible();
  expect(await decBlockers()).not.toContain("adviser has not confirmed");
});

test("5b. an import IGST landed cost keeps December from closing until finance confirms import IGST; then it closes", async ({ page }) => {
  test.setTimeout(240_000);
  const main = page.getByRole("main");
  // The app's today, then 2 January 2027 so that December has ended (the browser clock only; nothing in the product changes).
  await page.clock.install({ time: new Date("2026-12-15T10:00:00+05:30") });
  await signInAs(page, "Farah Khan");
  // E9.4: the Singapore book needs its opening balances before November or December can close.
  await postOpeningBalances(page, "co-sg");

  // A landed cost on GRN-000019: import IGST only, paid by Singapore in SGD.
  await page.goto("/money/landed-costs/new?receipt=rcp-000019");
  await expect(main.getByRole("heading", { level: 1, name: "New landed cost" })).toBeVisible();
  await main.getByRole("button", { name: "Remove" }).nth(1).click();
  await pick(page, main.locator("#lc-kind-0"), "Import IGST");
  await pick(page, main.locator("#lc-ccy-0"), "SGD");
  await pick(page, main.locator("#lc-payer-0"), "ENZI Singapore");
  await fillStable(main.getByLabel("Amount 1"), "50");
  await expect(main.getByText(/^Import IGST, kept out of cost: /)).toBeVisible();
  await main.getByRole("button", { name: "Save as draft" }).click();
  await expect(page).toHaveURL(/\/money\/landed-costs\/view\/?\?id=/);
  await main.getByRole("button", { name: "Post to the books" }).click();
  const journalLink = main.getByRole("link", { name: /^JE-SG-2627-\d{6}$/ });
  await expect(journalLink).toBeVisible();
  await journalLink.click();
  await expect(main.getByText("Placeholder", { exact: true })).toBeVisible();

  await page.clock.setSystemTime(new Date("2027-01-02T10:00:00+05:30"));
  await postNewEvents(page);
  const closeDialog = (periodId: string) => openChecklist(page, periodId);
  let dialog = await closeDialog("co-sg-2026-08");
  await dialog.getByRole("button", { name: "Close period" }).click();
  await expect(dialog.getByText(/^Closed by Farah Khan, /)).toBeVisible();

  // With the markup confirmed, only the landed cost's IGST placeholder stops December.
  await page.goto("/money/intercompany");
  await main.getByRole("button", { name: "Confirm with adviser" }).click();
  const markup = page.getByRole("dialog", { name: "Confirm the transfer markup" });
  await markup.getByLabel("Note (who confirmed)").fill("Sathguru");
  await markup.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(markup).toBeHidden();
  // E24 R8: the Singapore close also needs December's foreign payables revalued.
  await page.goto("/money/fx/revaluation?period=co-sg-2026-09");
  await main.getByRole("button", { name: "Post revaluation" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Post", exact: true }).click();
  await expect(main.getByRole("status").filter({ hasText: /^Posted:/ })).toBeVisible();
  dialog = await closeDialog("co-sg-2026-09");
  const list = dialog.getByRole("list", { name: "Close checklist" });
  const toDo = checklistRows(dialog).filter({ hasText: /^To do/ });
  await expect(toDo).toHaveCount(1);
  await expect(toDo).toContainText("Adviser settings are confirmed");
  await expect(list.getByText(/^1 journal uses a setting the adviser has not confirmed\.$/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close period" })).toBeDisabled();
  await dialog.getByRole("link", { name: "Back to periods" }).click();

  // Confirm import IGST: a blank note is refused; then the button goes.
  await page.goto("/money/intercompany");
  await main.getByRole("button", { name: "Confirm import IGST" }).click();
  const igst = page.getByRole("dialog", { name: "Confirm import IGST" });
  await expect(igst.getByRole("combobox", { name: "Singapore book: recoverable" })).toHaveText("Yes");
  await pick(page, igst.getByRole("combobox", { name: "India book: recoverable" }), "No");
  await expect(igst.getByLabel("Confirmed on")).toHaveValue("2027-01-02");
  await igst.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(igst.getByRole("alert")).toHaveText("Say what the adviser confirmed.");
  await igst.getByLabel("Note (who confirmed)").fill("Sathguru, IGST memo");
  await igst.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(igst).toBeHidden();
  await expect(main.getByRole("button", { name: "Confirm import IGST" })).toHaveCount(0);
  await page.goto("/money/books");
  await main.getByRole("link", { name: "ENZI India" }).click();
  const igstRow = main.getByRole("table", { name: "Book settings" }).getByRole("row").filter({ hasText: "Import IGST recoverable" });
  await expect(igstRow).toContainText("No");
  await expect(igstRow).toContainText("Confirmed");

  dialog = await closeDialog("co-sg-2026-09");
  await expect(dialog.getByText("Nothing stops this period from closing.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close period" }).click();
  await expect(dialog.getByText(/^Closed by Farah Khan, /)).toBeVisible();
  await page.goto("/money/periods");
  await expect(main.getByRole("row").filter({ hasText: "co-sg-2026-09" })).toContainText("Closed");
});
