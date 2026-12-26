import { expect, localDate, pick, signInAs, switchTo, test } from "./flow";
import { fillStable } from "./money";

// Plan E32.8: one defect from the check to the report, through the real screens.
// Seed: GRN-000018 (PO-IN-000225, Kavya) still has 20 XS joggers waiting for inspection.

const XS = "Flex Jogger · Charcoal · XS";
const KAVYA = "Kavya Apparels Tiruppur";

test("QC rejects 3 of 10, opens a corrective action; sourcing sends them back and marks it done; QC closes it and the report shows the defect", async ({ page }) => {
  test.setTimeout(300_000);
  const main = page.getByRole("main");

  // QC passes 10 of the 20 waiting, then rejects 3 of the other 10.
  await signInAs(page, "Meera Iyer");
  await page.goto("/stock/inspection");
  const pieces = main.getByLabel(`Pieces to release, ${XS} Awaiting inspection`, { exact: true });
  // the row is drawn again with what is left, so wait for that before typing
  const left = (n: string) => main.getByRole("row").filter({ has: page.getByLabel(`Pieces to release, ${XS} Awaiting inspection`, { exact: true }) }).getByRole("cell", { name: n, exact: true });
  await fillStable(pieces, "10");
  await main.getByRole("button", { name: `Pass ${XS} Awaiting inspection` }).click();
  await expect(left("10")).toBeVisible();
  await fillStable(pieces, "3");
  await main.getByRole("button", { name: `Reject ${XS} Awaiting inspection` }).click();
  const reason = page.getByRole("dialog");
  await pick(page, reason.getByRole("combobox", { name: "Defect type" }), "Skipped stitch");
  await reason.getByRole("button", { name: "Save", exact: true }).click();
  await expect(reason).toBeHidden();
  await expect(left("7")).toBeVisible();

  // The action is opened from the receipt, filled in.
  await page.goto("/buying/receipts/view?id=rcp-000018");
  await main.getByRole("link", { name: "Open corrective action" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "New corrective action" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Supplier" })).toHaveText(KAVYA);
  await expect(main.getByLabel("What is wrong")).toHaveValue("GRN-000018: Skipped stitch");
  await pick(page, "Owner", "Aditi Rao");
  await fillStable(main.getByLabel("Due date"), localDate(7));
  await main.getByRole("button", { name: "Open action" }).click();
  await expect(page).toHaveURL(/\/making\/actions\/view\/?\?id=/);
  const actionUrl = page.url();
  await expect(main.getByRole("link", { name: "Goods receipt" })).toHaveAttribute("href", /\/buying\/receipts\/view\/?\?id=rcp-000018$/);

  // Sourcing sends the 3 back from "Rejected, still here".
  await switchTo(page, "Aditi Rao");
  await page.goto("/stock/inspection");
  const rejected = main.getByRole("table", { name: "Rejected, still here" }).getByRole("row").filter({ hasText: "GRN-000018" });
  await expect(rejected).toContainText("Skipped stitch");
  await rejected.getByRole("link", { name: "Send back GRN-000018" }).click();
  await expect(main.getByLabel(/^Quantity for /)).toHaveValue("3");
  await main.getByRole("button", { name: "Raise goods return" }).click();
  await expect(page).toHaveURL(/\/buying\/returns\/view\/?\?id=/);
  await main.getByRole("button", { name: "Mark as sent" }).click();
  const send = page.getByRole("dialog");
  // Bhiwandi also holds rejected M joggers from the opening stock: the receipt's own XS are filled, not those.
  await expect(send.getByLabel("Send Flex Jogger · Charcoal XS Rejected", { exact: true })).toHaveValue("3");
  await expect(send.getByLabel("Send Flex Jogger · Charcoal M Rejected R-01-01", { exact: true })).toHaveValue("0");
  await expect(send.getByText("3 of 3 raised")).toBeVisible();
  await send.getByRole("button", { name: "Send", exact: true }).click();
  await expect(send).toBeHidden();
  await expect(main.getByText("Sent from")).toBeVisible();

  // Sourcing says what was fixed; QC checks it and closes the action.
  await page.goto(actionUrl);
  await fillStable(main.getByLabel("What was fixed"), "The factory changed the needle and restitched the lot.");
  await main.getByRole("button", { name: "Mark done" }).click();
  await expect(main.getByText("Done, to check", { exact: true })).toBeVisible();
  await switchTo(page, "Meera Iyer");
  await main.getByRole("button", { name: "Fixed: close it" }).click();
  await expect(main.getByText("Closed", { exact: true })).toBeVisible();

  // The report counts the 3 rejected against the supplier.
  await page.goto("/making/defects/report");
  const report = main.getByRole("table", { name: "Defect report" });
  await expect(report).toBeVisible();
  const column = (await report.getByRole("columnheader").allTextContents()).indexOf("Rejected (pcs)");
  const row = report.getByRole("row").filter({ hasText: "Skipped stitch" }).filter({ hasText: KAVYA });
  await expect(row.getByRole("cell").nth(column)).toHaveText("3");
});
