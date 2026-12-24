import { readFile } from "node:fs/promises";
import { type Page } from "@playwright/test";
import { expect, reload, signInAs, test } from "./flow";

// E5.6 (ADR-218..222): export the styles, change the file and import it (all or nothing), save a filtered list and open it
// after a reload, copy a style, copy a transfer.

const caption = (page: Page) => page.getByRole("main").getByText(/^\d+ of \d+ styles$/);
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** The cells of one exported line; no cell of the seed styles holds a line break. */
const cells = (line: string) => [...line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map((m) => m[1]!);
const csv = (...lines: string[][]) => ({ name: "styles.csv", mimeType: "text/csv", buffer: Buffer.from(`\uFEFF${lines.map((l) => l.join(",")).join("\r\n")}`) });

async function styleCounts(page: Page) {
  await expect(caption(page)).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Pace Tee", exact: true })).toBeVisible();
  const [, shown, total] = (await caption(page).textContent())!.match(/^(\d+) of (\d+)/)!;
  return { shown: Number(shown), total: Number(total) };
}

test("the exported file is changed and imported: a bad line blocks it all, the fixed file applies", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");

  await signInAs(page, "Aditi Rao");
  await page.goto("/stock/styles");
  const { total } = await styleCounts(page);

  const downloading = page.waitForEvent("download");
  await main.getByRole("button", { name: `Export ${total} styles` }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^styles-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = await readFile(await download.path(), "utf8");
  expect(text.startsWith("\uFEFFCode,Name,")).toBe(true);
  const lines = text.slice(1).split("\r\n");
  expect(lines).toHaveLength(total + 1);

  const head = cells(lines[0]!);
  const column = (name: string) => head.indexOf(name);
  const pace = cells(lines.find((l) => l.startsWith("pace-tee,"))!);
  const mrp = Number(pace[column("MRP")]) + 100;
  const set = (row: string[], name: string, value: string) => row.map((v, i) => (i === column(name) ? value : v));
  const changed = set(pace, "MRP", String(mrp));
  const added = set(set(changed, "Code", "pace-tee-two"), "Name", "Pace Tee Two");

  await main.getByRole("link", { name: "Import styles" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Import styles" })).toBeVisible();
  const file = main.getByLabel("CSV file");

  // One broken line: nothing can be applied.
  await file.setInputFiles(csv(head, changed, set(added, "MRP", "abc")));
  await expect(main.getByRole("row").filter({ hasText: "pace-tee-two" })).toContainText("To fix");
  await expect(main.getByRole("button", { name: "Apply 1 change" })).toBeDisabled();
  await page.goto("/stock/styles");
  expect((await styleCounts(page)).total).toBe(total);

  // The fixed file applies both lines.
  await page.goto("/stock/styles/import");
  await file.setInputFiles(csv(head, changed, added));
  await main.getByRole("button", { name: "Apply 2 changes" }).click();
  await expect(page.getByText("1 added, 1 changed.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/stock\/styles\/?$/);
  await expect(caption(page)).toHaveText(`${total + 1} of ${total + 1} styles`);
  for (const name of ["Pace Tee", "Pace Tee Two"]) {
    const row = main.getByRole("row").filter({ has: page.getByRole("link", { name, exact: true }) });
    await main.getByRole("searchbox").fill(name);
    await expect(row.getByRole("cell", { name: rupees(mrp), exact: true })).toBeVisible();
  }
});

test("a saved list comes back after a reload, and a copied style is saved as a new one", async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");
  const accessories = main.getByRole("radio", { name: "Accessories" });

  await signInAs(page, "Aditi Rao");
  await page.goto("/stock/styles");
  const { total } = await styleCounts(page);
  await accessories.click();
  await expect(caption(page)).not.toHaveText(`${total} of ${total} styles`);
  const filtered = (await caption(page).textContent())!;
  await main.getByRole("button", { name: "Save this list" }).click();
  await dialog.getByLabel("List name").fill("Accessories only");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();

  await reload(page);
  await expect(caption(page)).toHaveText(`${total} of ${total} styles`);
  await main.getByRole("button", { name: "Saved lists" }).click();
  await page.getByRole("menuitem", { name: "Accessories only" }).click();
  await expect(accessories).toBeChecked();
  await expect(caption(page)).toHaveText(filtered);

  await page.goto("/stock/styles/view?id=sty-pace-tee");
  await main.getByRole("link", { name: "Copy style" }).click();
  await expect(page).toHaveURL(/\/stock\/styles\/new\/?\?copy=sty-pace-tee$/);
  await expect(main.getByLabel("Style name")).toHaveValue("Copy of Pace Tee");
  await expect(main.getByLabel("Code", { exact: true })).toHaveValue("");
  const mrp = Number(await main.getByLabel("MRP in rupees").inputValue());
  await main.getByLabel("Code", { exact: true }).fill("pace-tee-copy");
  await main.getByRole("button", { name: "Save style" }).click();
  await expect(page).toHaveURL(/\/stock\/styles\/?$/);
  await expect(caption(page)).toHaveText(`${total + 1} of ${total + 1} styles`);
  await main.getByRole("searchbox").fill("Copy of Pace Tee");
  const row = main.getByRole("row").filter({ has: page.getByRole("link", { name: "Copy of Pace Tee", exact: true }) });
  await expect(row.getByRole("cell", { name: rupees(mrp), exact: true })).toBeVisible();
});

test("a closed transfer is copied with its asked quantities into a new request", async ({ page }) => {
  const main = page.getByRole("main");
  const line = main.getByRole("table").first().getByRole("row").nth(1).getByRole("cell");

  await signInAs(page, "Rajesh Patil");
  await page.goto("/stock/transfers/view?id=tr-seed-1");
  await expect(line.first()).toBeVisible();
  const number = (await main.getByRole("heading", { level: 1 }).textContent())!.trim();
  const item = (await line.nth(0).textContent())!;
  const asked = (await line.nth(1).textContent())!;
  const [from, to] = (await main.getByText(/^.+ to .+$/).first().textContent())!.split(" to ");

  await main.getByRole("link", { name: "Copy transfer" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "New transfer" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "From" })).toHaveText(from!);
  await expect(main.getByRole("combobox", { name: "To" })).toHaveText(to!);
  await expect(main.getByRole("combobox", { name: "SKU" })).toHaveText(item);
  await expect(main.getByLabel("Quantity")).toHaveValue(asked);
  await main.getByRole("button", { name: "Request the transfer" }).click();

  await expect(page).toHaveURL(/\/stock\/transfers\/view\/?\?id=(?!tr-seed-1)/);
  await expect(main.getByRole("heading", { level: 1 })).not.toHaveText(number);
  await expect(main.getByText("Requested", { exact: true }).first()).toBeVisible();
  await expect(line.nth(0)).toHaveText(item);
  await expect(line.nth(1)).toHaveText(asked);
});
