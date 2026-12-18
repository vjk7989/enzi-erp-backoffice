import { expect, pick, signInAs, test, editUrl } from "./flow";
import { makingUrl, openTab } from "./making";

// Epic E16 (docs/bmad/epics/e16-stage-list-multilevel-bom.md): the semi-finished "Printed front panel" with three Made from lines
// (and no loop), its 2 % line on TP-000004 shown as raw ink in the cost sheet, the Pace Tee's "With embroidery" stage list, and a
// production order that follows that list, is made for a customer order and lists its raw materials.

const STYLE = "/stock/styles/view?id=sty-pace-tee";

test("the Printed front panel is made from three lines, and adding the panel to its own list is refused", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto(editUrl("materials", "mat-sf-prt-panel"));
  await expect(main.getByRole("heading", { level: 1, name: "Edit Printed front panel" })).toBeVisible();
  const made = main.getByRole("group", { name: "Made from" });
  await expect(made.getByRole("combobox", { name: "Material" })).toHaveCount(3);

  await pick(page, made.getByRole("combobox", { name: "Material" }).first(), "Printed front panel · semi-finished");
  await main.getByRole("button", { name: "Save material" }).click();
  await expect(main.getByRole("alert")).toContainText("Printed front panel is made from itself (Printed front panel → Printed front panel).");
  await expect(page).toHaveURL(/\/buying\/materials\/edit\/?\?id=/);
});

test("TP-000004 lists the panel with 2 % shrinkage; its cost sheet costs the white ink and has no panel row", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Kabir Menon");
  await page.goto(makingUrl("tech-packs", "tp-shift-hoodie-v1"));
  await expect(main.getByRole("heading", { level: 1, name: "Shift Hoodie v1" })).toBeVisible();
  const tabs = main.getByRole("tablist", { name: "Tech pack views" });

  await openTab(tabs, "BOM");
  const bom = main.getByRole("table", { name: /materials per garment/ });
  const panel = bom.getByRole("row").filter({ has: page.getByRole("cell", { name: "Printed front panel · semi-finished", exact: true }) });
  await expect(panel).toHaveCount(1);
  await expect(panel.getByRole("cell", { name: "2 %", exact: true })).toBeVisible();

  await openTab(tabs, "Cost sheet");
  await openTab(main.getByRole("tablist", { name: "Colour" }), "Bone");
  const cost = main.getByRole("table", { name: "Cost of materials per garment" });
  await expect(cost.getByRole("cell", { name: /^Plastisol print ink, white/ })).toHaveCount(1);
  await expect(cost.getByText("Printed front panel")).toHaveCount(0);
});

test("the Pace Tee shows Standard and With embroidery, and the edit dialog refuses a duplicate stage name", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto(STYLE);
  await expect(main.getByText("Standard: Cut → Stitch → Finish → Pack", { exact: true })).toBeVisible();
  await expect(main.getByText(/^With embroidery: .*Embroidery \(job work\)/)).toBeVisible();

  await main.getByRole("button", { name: "Edit stage lists" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit stage lists" });
  await dialog.getByRole("button", { name: "Add stage", exact: true }).click();
  await dialog.getByLabel("Stage 5 name", { exact: true }).fill("cut");
  await dialog.getByRole("button", { name: "Save stage lists" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Cut is in the list twice.");
  await expect(dialog).toBeVisible();
});

test("PO-IN-000222 planned on With embroidery for a customer order: embroidery stage, Made for link, raw materials; stage reports are checked against the previous stage", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  await signInAs(page, "Aditi Rao");
  await page.goto("/making/production-orders/new");
  await pick(page, "Job-work order line", /^PO-IN-000222 · /);
  await pick(page, "Stage list", /^With embroidery/);
  await expect(main.getByLabel("Embroidery", { exact: true })).toBeVisible();
  await pick(page, "Made for", "Customer order");
  await pick(page, "Customer order", "ENZ-100245");
  for (const s of ["XS", "XXL"]) await main.getByLabel(`${s} parts`, { exact: true }).fill("0");
  for (const [s, p] of Object.entries({ S: "1", M: "2", L: "2", XL: "1" })) await main.getByLabel(`${s} parts`, { exact: true }).fill(p);
  await expect(main.locator('p[aria-live="polite"]').filter({ hasText: /^Total/ })).toHaveText("Total 1200 of 1200");
  await main.getByRole("button", { name: "Plan production", exact: true }).click();
  await expect(page).toHaveURL(/\/making\/production-orders\/view\/?\?id=/);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(/^PRD-\d{6}$/);

  const fact = (label: string) => main.locator('[data-slot="fact-cell"]').filter({ has: page.getByText(label, { exact: true }) }).locator("dd").first();
  await expect(fact("Made for")).toContainText("Make to order · ENZ-100245");
  await expect(fact("Made for").getByRole("link", { name: "ENZ-100245" })).toHaveAttribute("href", /\/orders\/view\/?\?id=/);
  const stages = main.getByRole("table", { name: "Stages" });
  await expect(stages.getByRole("cell", { name: "Embroidery (job work)", exact: true })).toBeVisible();

  const raw = main.getByRole("table", { name: "Raw materials for this order" });
  await expect(raw.getByRole("columnheader", { name: "For 1200 pieces" })).toBeVisible();
  const jersey = raw.getByRole("row").filter({ has: page.getByRole("cell", { name: "Single jersey 180 gsm · Ember", exact: true }) });
  await expect(jersey).toContainText("336");
  const care = raw.getByRole("row").filter({ has: page.getByRole("cell", { name: "Printed care label", exact: true }) });
  await expect(care).toContainText("1,200");

  // Cut: 100 in, 95 good. Embroidery then cannot take in 96.
  const report = async (stage: string, i: string, g: string, r: string) => {
    await main.getByRole("button", { name: "Report progress" }).click();
    const dialog = page.getByRole("dialog", { name: "Report progress" });
    await pick(page, dialog.getByRole("combobox", { name: "Stage" }), stage);
    await dialog.getByLabel("In", { exact: true }).fill(i);
    await dialog.getByLabel("Good", { exact: true }).fill(g);
    await dialog.getByLabel("Rejected", { exact: true }).fill(r);
    await dialog.getByRole("button", { name: "Save report" }).click();
    return dialog;
  };
  await expect(await report("Cut", "100", "95", "5")).toBeHidden();
  const cut = stages.getByRole("row").filter({ has: page.getByRole("cell", { name: "Cut", exact: true }) });
  await expect(cut.getByRole("cell").nth(3)).toHaveText("95");

  const refused = await report("Embroidery", "96", "90", "6");
  await expect(refused.getByRole("alert")).toHaveText("Only 95 good pieces came out of cut, so embroidery cannot take in 96.");
});

test("the designer has no stage-list or plan actions: Stock is closed to the role, the plan form is view-only, no Report progress", async ({ page }) => {
  const main = page.getByRole("main");
  await signInAs(page, "Kabir Menon");
  await page.goto(STYLE);
  await expect(main.getByText("You don't have access to Stock.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Edit stage lists" })).toHaveCount(0);
  await page.goto("/making/production-orders/new");
  await expect(main.getByText("Only sourcing or the founder can plan production.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Plan production" })).toHaveCount(0);
  await page.goto(makingUrl("production-orders", "prd-000001"));
  await expect(main.getByRole("heading", { level: 1, name: "PRD-000001" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Report progress" })).toHaveCount(0);
});
