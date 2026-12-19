import { expect, signInAs, switchTo, test } from "./flow";

// E6.4 (ADR-190..193): the founder gives every SKU a barcode, the label and the style detail show it, a picture is added,
// the store scans the GTIN at the till; the key refusals; a warehouse user can only look.

const GTIN = "2000000001166";
const PACE = "/stock/styles/view?id=sty-pace-tee";
// A 1 x 1 PNG, so the browser's own canvas resize runs.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("barcodes and pictures: bulk assign, label, style detail, picture, till scan; refusals; warehouse sees no controls", async ({ page }) => {
  test.setTimeout(180_000);
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog");

  // 1. Founder: the company card shows the in-store note; a short prefix is refused; then every SKU gets a barcode.
  await signInAs(page, "Sujith");
  await page.goto("/settings/company");
  await expect(main.getByText(/^In-store only: numbers starting with 20-29/)).toBeVisible();
  await main.getByRole("button", { name: "Edit ENZI India" }).click();
  await dialog.getByLabel("GS1 prefix").fill("12345");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Use 7 to 10 digits for the GS1 prefix.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await main.getByRole("button", { name: "Give barcodes to 228 SKUs" }).click();
  await expect(main.getByText("Every SKU of an active style has a barcode.")).toBeVisible();

  // 2. The Pace Tee detail shows the GTIN; the label sheet draws it.
  await page.goto(PACE);
  await expect(main.getByText(GTIN, { exact: true })).toBeVisible();
  await page.goto("/warehouse/labels/print?kind=sku&style=sty-pace-tee&copies=1");
  await expect(page.getByRole("img", { name: `Barcode ${GTIN}` }).first()).toBeVisible();

  // 3. A .txt picture is refused; a PNG for Bone is kept and the styles list shows the Pace Tee thumbnail.
  await page.goto(PACE);
  await main.getByLabel("Picture for Bone").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(main.getByText("Choose a JPEG, PNG or WebP picture.")).toBeVisible();
  await main.getByLabel("Picture for Bone").setInputFiles({ name: "bone.png", mimeType: "image/png", buffer: PNG });
  await expect(main.getByRole("img", { name: "Pace Tee in Bone" })).toBeVisible();
  await page.goto("/stock/styles");
  await expect(main.getByRole("img", { name: "Pace Tee", exact: true })).toBeVisible();

  // 4. A warehouse user sees the pictures but no inputs, and no barcode button.
  await switchTo(page, "Rajesh Patil");
  await page.goto(PACE);
  await expect(main.getByRole("img", { name: "Pace Tee in Ember" })).toBeVisible();
  await expect(main.getByLabel("Picture for Bone")).toHaveCount(0);
  await page.goto("/settings/company");
  await expect(main.getByRole("button", { name: /^Give barcodes/ })).toHaveCount(0);

  // 5. The store user scans the GTIN at the till; a near number is refused; the ember picture shows.
  await switchTo(page, "Priya Nair");
  await page.goto("/selling/till");
  await expect(main.getByRole("heading", { level: 1, name: "Till" })).toBeVisible();
  const openTill = main.getByRole("button", { name: "Open till" });
  const closeTill = main.getByRole("button", { name: "Close the till" });
  await expect(openTill.or(closeTill)).toBeVisible();
  if (await openTill.isVisible()) {
    await main.getByLabel("Float (₹)").fill("2000");
    await openTill.click();
  }
  await expect(closeTill).toBeVisible();
  const code = main.getByLabel("SKU code");
  await expect(async () => {
    await code.fill("2000000001167");
    await expect(code).toHaveValue("2000000001167", { timeout: 500 });
  }).toPass();
  await main.getByRole("button", { name: "Add item" }).click();
  await expect(main.getByRole("alert")).toHaveText("No item with the code 2000000001167");
  await code.fill(GTIN);
  await main.getByRole("button", { name: "Add item" }).click();
  await expect(main.getByText("Pace Tee · Ember · S × 1")).toBeVisible();
  await main.getByRole("radio", { name: "Pace Tee" }).click();
  await main.getByRole("radio", { name: "Ember" }).click();
  await expect(main.getByRole("img", { name: "Pace Tee in Ember" })).toBeVisible();
});
