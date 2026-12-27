// E16.7 edges: shrinkage input on the tech pack form, semi-finished lines (cycle, depth, empty list), BOM row ids,
// the BOM tab's Shrinkage column, and the exploded cost sheet (hoodie with the printed panel from the E16.6 seed).
import { localToday } from "@enzi/domain/dates";
import { costSheet } from "@enzi/domain/production/costing";
import type { Material } from "@enzi/domain";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { fxRepo } from "../../buying/masters";
import { materialRepo } from "../../buying/materials/data";
import { priceListRepo } from "../../buying/price-lists/data";
import { styleRepo } from "../../stock/styles/data";
import { techPackRepo } from "./data";
import { TechPackDetail } from "./detail";
import { TechPackForm } from "./form";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const as = (ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, "usr-kabir");
  return render(ui, { wrapper: AppProviders });
};
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const change = (id: string, value: string) => fireEvent.change(byId(id), { target: { value } });
const chooseLater = async (triggerId: string, option: string) => {
  fireEvent.keyDown(byId(triggerId), { key: "Enter" });
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" });
};
const fact = (label: string) => screen.queryByText(label, { selector: "dt" })?.nextElementSibling?.textContent ?? null;
const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const paise = (n: number) => inr2.format(n).replace("-", "\u2212");

const PACK = "tp-pace-tee-v2";
const HOODIE = "tp-shift-hoodie-v1";
const SHRINK = "Shrinkage must be 0 or more and below 100 %.";
const NOTE = "Semi-finished items are shown as the raw materials they are made from.";

/** Adds a material with a fixed id (semi-finished ones carry `bom`). */
const addMaterial = (id: string, m: Partial<Material> & Pick<Material, "kind" | "code" | "name" | "uom">) =>
  materialRepo.createWithId(id, m as never);

/** Adds the material only when the seed does not already hold it (E16.6 seeds the ink and the panel). */
const ensureMaterial = async (id: string, m: Parameters<typeof addMaterial>[1]) => {
  if (!(await materialRepo.get(id))) await addMaterial(id, m);
};

/** The E16.6 hoodie shape: ink, a printed panel (bone and ember terry 4 % each, ink 10 %), panel at 2 % on the hoodie. Uses the seeded records when present. */
async function hoodieWithPanel() {
  await ensureMaterial("mat-ink-plst-wht", { kind: "trim", code: "INK-PLST-WHT", name: "Plastisol print ink, white", uom: "kg", preferredSupplierId: "sup-metro" });
  await ensureMaterial("mat-sf-prt-panel", {
    kind: "semi-finished",
    code: "SF-PRT-PANEL",
    name: "Printed front panel",
    uom: "pcs",
    bom: [
      { materialId: "mat-try-bone", qtyPerGarment: 0.12, uom: "kg", colourCode: "bone", shrinkagePct: 4 },
      { materialId: "mat-try-ember", qtyPerGarment: 0.12, uom: "kg", colourCode: "ember", shrinkagePct: 4 },
      { materialId: "mat-ink-plst-wht", qtyPerGarment: 0.02, uom: "kg", shrinkagePct: 10 },
    ],
  });
  const pack = await techPackRepo.get(HOODIE);
  if (pack!.bom.some((l) => l.materialId === "mat-sf-prt-panel")) return;
  await techPackRepo.update(HOODIE, { bom: [...pack!.bom, { materialId: "mat-sf-prt-panel", qtyPerGarment: 1, uom: "pcs", shrinkagePct: 2 }] });
}

/** The domain's cost sheet for a pack and colour, over the same stored masters the screen reads. */
async function domainSheet(packId: string, colourCode: string | undefined) {
  const pack = (await techPackRepo.get(packId))!;
  const style = (await styleRepo.get(pack.styleId))!;
  return costSheet({
    techPack: pack,
    materials: (await materialRepo.list({ pageSize: 10_000 })).items,
    priceLists: (await priceListRepo.list({ pageSize: 10_000 })).items,
    fxRates: (await fxRepo.list({ pageSize: 10_000 })).items,
    style,
    date: localToday(),
    colourCode,
  });
}

async function openCost(id: string) {
  as(<TechPackDetail id={id} />);
  await screen.findByRole("heading", { level: 1 });
  openTab("Cost sheet");
  return screen.findByRole("table", { name: "Cost of materials per garment" });
}

async function openForm() {
  as(<TechPackForm id={PACK} />);
  await screen.findByRole("button", { name: "Save the draft" });
  return JSON.stringify(await techPackRepo.get(PACK));
}
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save the draft" }));
const refusedWith = async (sentence: string, before: string) => {
  save();
  expect(await screen.findByText(sentence)).toBeInTheDocument();
  expect(JSON.stringify(await techPackRepo.get(PACK))).toBe(before);
  expect(push).not.toHaveBeenCalled();
};

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
});

describe("Shrinkage input (AC 1, 2, 6)", () => {
  it.each([
    ["", undefined],
    ["   ", undefined],
    ["0", 0],
    ["0.5", 0.5],
    ["99.999", 99.999],
    [" 5 ", 5],
  ])("accepts %j and stores %j", async (value, stored) => {
    await openForm();
    change("bom-shr-0", value);
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const pack = await techPackRepo.get(PACK);
    expect(pack?.bom[0].shrinkagePct).toBe(stored);
    expect(pack?.bom[0].materialId).toBe("mat-jer-ember");
    expect(screen.queryByText(SHRINK)).toBeNull();
  });

  it.each(["100", "-0.001", "abc", "1e2", "Infinity", "-Infinity", "100.0001", "0x10", "1e1"])("refuses %j with the sentence and writes nothing", async (value) => {
    const before = await openForm();
    change("bom-shr-0", value);
    await refusedWith(SHRINK, before);
  });

  it("refuses a bad shrinkage on a later line too, not only the first", async () => {
    const before = await openForm();
    change("bom-shr-3", "150");
    await refusedWith(SHRINK, before);
  });

  it("an existing pack keeps its shrinkage when something else is edited", async () => {
    const pack = await techPackRepo.get(PACK);
    await techPackRepo.update(PACK, { bom: pack!.bom.map((b, i) => (i === 0 ? { ...b, shrinkagePct: 2.5 } : i === 3 ? { ...b, shrinkagePct: 0.5 } : b)) });
    await openForm();
    expect(byId("bom-shr-0")).toHaveValue("2.5");
    expect(byId("bom-shr-1")).toHaveValue("");
    expect(byId("bom-shr-3")).toHaveValue("0.5");
    change("tp-notes", "Bound neck.");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const after = await techPackRepo.get(PACK);
    expect(after?.constructionNotes).toBe("Bound neck.");
    expect(after?.bom.map((b) => b.shrinkagePct)).toEqual([2.5, undefined, undefined, 0.5]);
  });

  it("a stored shrinkage of 0 shows blank (blank = 0)", async () => {
    const pack = await techPackRepo.get(PACK);
    await techPackRepo.update(PACK, { bom: pack!.bom.map((b, i) => (i === 0 ? { ...b, shrinkagePct: 0 } : b)) });
    await openForm();
    expect(byId("bom-shr-0")).toHaveValue("");
  });
});

describe("Semi-finished lines on save (AC 2)", () => {
  it("a picked semi-finished line whose list cycles back is refused with the bomTreeProblem sentence", async () => {
    await addMaterial("mat-cyc-a", { kind: "semi-finished", code: "SF-CYC-A", name: "Cycle A", uom: "pcs", bom: [{ materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
    await addMaterial("mat-cyc-b", { kind: "semi-finished", code: "SF-CYC-B", name: "Cycle B", uom: "pcs", bom: [{ materialId: "mat-cyc-a", qtyPerGarment: 1, uom: "pcs" }] });
    await materialRepo.update("mat-cyc-a", { bom: [{ materialId: "mat-cyc-b", qtyPerGarment: 1, uom: "pcs" }] });
    const before = await openForm();
    await chooseLater("bom-mat-0", "Cycle A · semi-finished");
    await refusedWith("Cycle A is made from itself (Cycle A → Cycle B → Cycle A).", before);
  });

  it("a semi-finished item made from itself is refused", async () => {
    await addMaterial("mat-loop", { kind: "semi-finished", code: "SF-LOOP", name: "Loop", uom: "pcs", bom: [{ materialId: "mat-loop", qtyPerGarment: 1, uom: "pcs" }] });
    const before = await openForm();
    await chooseLater("bom-mat-0", "Loop · semi-finished");
    await refusedWith("Loop is made from itself (Loop → Loop).", before);
  });

  it("a semi-finished item with no materials list yet is refused", async () => {
    await addMaterial("mat-empty", { kind: "semi-finished", code: "SF-EMPTY", name: "Empty panel", uom: "pcs", bom: [] });
    const before = await openForm();
    await chooseLater("bom-mat-0", "Empty panel · semi-finished");
    await refusedWith("Empty panel has no materials list yet.", before);
  });

  describe("depth: tech pack line = level 1, more than 6 refused", () => {
    // Deep k is made from Deep k+1; Deep 7 is made from the care label.
    const chain = async () => {
      await addMaterial("mat-deep-7", { kind: "semi-finished", code: "SF-D7", name: "Deep 7", uom: "pcs", bom: [{ materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
      for (let k = 6; k >= 1; k--)
        await addMaterial(`mat-deep-${k}`, { kind: "semi-finished", code: `SF-D${k}`, name: `Deep ${k}`, uom: "pcs", bom: [{ materialId: `mat-deep-${k + 1}`, qtyPerGarment: 1, uom: "pcs" }] });
    };

    it("7 levels (Deep 2 … Deep 7, care label) is refused at the care label", async () => {
      await chain();
      const before = await openForm();
      await chooseLater("bom-mat-0", "Deep 2 · semi-finished");
      await refusedWith("The materials list is more than 6 levels deep at Printed care label.", before);
    });

    it("exactly 6 levels (Deep 3 … Deep 7, care label) is saved", async () => {
      await chain();
      await openForm();
      await chooseLater("bom-mat-0", "Deep 3 · semi-finished");
      save();
      await waitFor(() => expect(push).toHaveBeenCalled());
      expect((await techPackRepo.get(PACK))?.bom[0].materialId).toBe("mat-deep-3");
    });
  });

  it("the material picker offers every kind; only semi-finished options carry the suffix", async () => {
    await hoodieWithPanel();
    await openForm();
    fireEvent.keyDown(byId("bom-mat-0"), { key: "Enter" });
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
    expect(names).toContain("Printed front panel · semi-finished");
    expect(names).toContain("Plastisol print ink, white");
    expect(names).toContain("Printed care label");
    expect(names.filter((n) => n.endsWith(" · semi-finished"))).toEqual(["Printed front panel · semi-finished"]);
  });
});

describe("BOM row ids (AC 1)", () => {
  const removeRow = (i: number) => {
    let el: HTMLElement | null = byId(`bom-shr-${i}`);
    while (el && within(el).queryByRole("button", { name: "Remove" }) === null) el = el.parentElement;
    fireEvent.click(within(el!).getByRole("button", { name: "Remove" }));
  };
  const parts = ["mat", "qty", "uom", "col", "shr"];

  it("every row has bom-mat/qty/uom/col-i and bom-shr-i", async () => {
    await openForm();
    for (let i = 0; i < 4; i++) for (const p of parts) expect(document.getElementById(`bom-${p}-${i}`)).not.toBeNull();
    expect(document.getElementById("bom-shr-4")).toBeNull();
  });

  it("removing a row re-numbers the rest in order; adding one appends the next index, blank", async () => {
    await openForm();
    ["1", "2", "3", "4"].forEach((v, i) => change(`bom-shr-${i}`, v));
    removeRow(1);
    expect([0, 1, 2].map((i) => (byId(`bom-shr-${i}`) as HTMLInputElement).value)).toEqual(["1", "3", "4"]);
    expect([0, 1, 2].map((i) => byId(`bom-qty-${i}`).getAttribute("value"))).toEqual(["0.28", "0.28", "1"]);
    for (const p of parts) expect(document.getElementById(`bom-${p}-3`)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add a material" }));
    for (const p of parts) expect(document.getElementById(`bom-${p}-3`)).not.toBeNull();
    expect(byId("bom-shr-3")).toHaveValue("");
    expect(byId("bom-qty-3")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Add a material" }));
    expect(byId("bom-shr-4")).toHaveValue("");
    change("bom-shr-4", "7");
    expect(byId("bom-shr-3")).toHaveValue("");
  });

  it("every Shrinkage % input is labelled (accessibility)", async () => {
    await openForm();
    const inputs = screen.getAllByLabelText("Shrinkage %");
    expect(inputs.map((el) => el.id)).toEqual(["bom-shr-0", "bom-shr-1", "bom-shr-2", "bom-shr-3"]);
    fireEvent.click(screen.getByRole("button", { name: "Add a material" }));
    expect(screen.getAllByLabelText("Shrinkage %")).toHaveLength(5);
  });
});

describe("BOM tab (AC 3)", () => {
  const bomTable = async (id: string) => {
    as(<TechPackDetail id={id} />);
    await screen.findByRole("heading", { level: 1 });
    openTab("BOM");
    return screen.findByRole("table", { name: /materials per garment/i });
  };
  const shrinkCell = (table: HTMLElement, material: string) => {
    const headers = within(table).getAllByRole("columnheader").map((h) => h.textContent);
    const col = headers.indexOf("Shrinkage");
    const row = within(table).getByText(material).closest("tr") as HTMLElement;
    return within(row).getAllByRole("cell")[col].textContent;
  };

  it("formats 2 as '2 %', 0.5 as '0.5 %', 0 and absent as blank", async () => {
    const pack = await techPackRepo.get(PACK);
    const pct = [2, 0.5, 0, undefined];
    await techPackRepo.update(PACK, { bom: pack!.bom.map((b, i) => (pct[i] === undefined ? b : { ...b, shrinkagePct: pct[i] })) });
    const table = await bomTable(PACK);
    await waitFor(() => expect(shrinkCell(table, "Single jersey 180 gsm · Ember")).toBe("2 %"));
    expect(shrinkCell(table, "Single jersey 180 gsm · Bone")).toBe("0.5 %");
    expect(shrinkCell(table, "Single jersey 180 gsm · Charcoal")).toBe("");
    expect(shrinkCell(table, "Printed care label")).toBe("");
    expect(within(table).getAllByText("All colours")).toHaveLength(1);
  });

  it("the suffix is only on the semi-finished line; the 'All colours' count grows by one for the uncoloured panel", async () => {
    await hoodieWithPanel();
    const table = await bomTable(HOODIE);
    expect(await within(table).findByText("Printed front panel · semi-finished")).toBeInTheDocument();
    expect(within(table).getAllByText(/ · semi-finished$/)).toHaveLength(1);
    expect(within(table).getByText("Printed care label")).toBeInTheDocument();
    expect(within(table).getByText("French terry 280 gsm · Bone")).toBeInTheDocument();
    expect(within(table).getAllByText("All colours")).toHaveLength(5);
    expect(shrinkCell(table, "Printed front panel · semi-finished")).toBe("2 %");
  });

  it("a flat pack keeps its 'All colours' count (jogger: 4) and has no suffix", async () => {
    const table = await bomTable("tp-flex-jogger-v1");
    expect(await within(table).findAllByText("All colours")).toHaveLength(4);
    expect(within(table).queryByText(/semi-finished/)).toBeNull();
  });
});

describe("Cost sheet (AC 4, 6)", () => {
  const rowNames = (table: HTMLElement) => within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);

  it("hoodie Bone (first colour): the ink, the Bone terry with panel shrinkage, no panel row and no Ember terry", async () => {
    await hoodieWithPanel();
    const table = await openCost(HOODIE);
    expect(await screen.findByRole("tab", { name: "Bone", selected: true })).toBeInTheDocument();
    await waitFor(() => expect(within(table).getByText("Plastisol print ink, white")).toBeInTheDocument());
    expect(within(table).queryByText(/Printed front panel/)).toBeNull();
    expect(within(table).queryByText("French terry 280 gsm · Ember")).toBeNull();
    const sheet = await domainSheet(HOODIE, "bone");
    expect(rowNames(table)).toHaveLength(sheet.lines.length);
    const terry = within(table).getByText("French terry 280 gsm · Bone").closest("tr") as HTMLElement;
    expect(Number(within(terry).getAllByRole("cell")[1].textContent)).toBeCloseTo(0.62 + 1.02 * 0.12 * 1.04, 6);
    const ink = within(table).getByText("Plastisol print ink, white").closest("tr") as HTMLElement;
    expect(Number(within(ink).getAllByRole("cell")[1].textContent)).toBeCloseTo(1.02 * 0.02 * 1.1, 6);
    expect(fact("Materials total")).toBe(paise(sheet.totals.materials));
    expect(fact("Cost per garment")).toBe(paise(sheet.totals.perGarment));
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("hoodie Ember: the Ember terry appears, totals follow the domain for Ember", async () => {
    await hoodieWithPanel();
    const table = await openCost(HOODIE);
    await screen.findByRole("tab", { name: "Ember" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Ember" }), { button: 0 });
    expect(await within(table).findByText("French terry 280 gsm · Ember")).toBeInTheDocument();
    expect(within(table).getByText("Plastisol print ink, white")).toBeInTheDocument();
    expect(within(table).queryByText(/Printed front panel/)).toBeNull();
    const sheet = await domainSheet(HOODIE, "ember");
    const ember = within(table).getByText("French terry 280 gsm · Ember").closest("tr") as HTMLElement;
    expect(Number(within(ember).getAllByRole("cell")[1].textContent)).toBeCloseTo(1.02 * 0.12 * 1.04, 6);
    const bone = within(table).getByText("French terry 280 gsm · Bone").closest("tr") as HTMLElement;
    expect(Number(within(bone).getAllByRole("cell")[1].textContent)).toBeCloseTo(0.62, 6);
    await waitFor(() => expect(fact("Materials total")).toBe(paise(sheet.totals.materials)));
    expect(fact("Cost per garment")).toBe(paise(sheet.totals.perGarment));
  });

  it("the picker appears when only a nested line is coloured", async () => {
    await addMaterial("mat-sf-nested", {
      kind: "semi-finished",
      code: "SF-NESTED",
      name: "Nested panel",
      uom: "pcs",
      bom: [
        { materialId: "mat-jer-bone", qtyPerGarment: 0.3, uom: "kg", colourCode: "bone" },
        { materialId: "mat-jer-ember", qtyPerGarment: 0.3, uom: "kg", colourCode: "ember" },
      ],
    });
    await techPackRepo.update(PACK, {
      bom: [
        { materialId: "mat-sf-nested", qtyPerGarment: 1, uom: "pcs" },
        { materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" },
      ],
    });
    const table = await openCost(PACK);
    expect(await screen.findByRole("tab", { name: "Ember", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Bone" })).toBeInTheDocument();
    expect(await within(table).findByText("Single jersey 180 gsm · Ember")).toBeInTheDocument();
    expect(screen.queryByText(/pick a colour/)).toBeNull();
  });

  it("the picker appears when the coloured line is two levels down", async () => {
    await addMaterial("mat-sf-inner", { kind: "semi-finished", code: "SF-INNER", name: "Inner", uom: "pcs", bom: [{ materialId: "mat-jer-bone", qtyPerGarment: 0.2, uom: "kg", colourCode: "bone" }] });
    await addMaterial("mat-sf-outer", { kind: "semi-finished", code: "SF-OUTER", name: "Outer", uom: "pcs", bom: [{ materialId: "mat-sf-inner", qtyPerGarment: 1, uom: "pcs" }] });
    await techPackRepo.update(PACK, { bom: [{ materialId: "mat-sf-outer", qtyPerGarment: 1, uom: "pcs" }, { materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
    await openCost(PACK);
    expect(await screen.findByRole("tab", { name: "Ember", selected: true })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Bone" }), { button: 0 });
    const table = screen.getByRole("table", { name: "Cost of materials per garment" });
    expect(await within(table).findByText("Single jersey 180 gsm · Bone")).toBeInTheDocument();
  });

  it("a non-semi-finished material carrying a coloured list shows no picker", async () => {
    await addMaterial("mat-fab-odd", {
      kind: "fabric",
      code: "FAB-ODD",
      name: "Odd fabric",
      uom: "kg",
      bom: [{ materialId: "mat-jer-bone", qtyPerGarment: 0.3, uom: "kg", colourCode: "bone" }],
    });
    await techPackRepo.update(PACK, { bom: [{ materialId: "mat-fab-odd", qtyPerGarment: 1, uom: "kg" }, { materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
    const table = await openCost(PACK);
    expect(await within(table).findByText("Printed care label")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Ember" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Bone" })).toBeNull();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("no picker and a note when every line, nested too, is for all colours", async () => {
    await ensureMaterial("mat-ink-plst-wht", { kind: "trim", code: "INK-PLST-WHT", name: "Plastisol print ink, white", uom: "kg" });
    await addMaterial("mat-sf-plain", { kind: "semi-finished", code: "SF-PLAIN", name: "Plain panel", uom: "pcs", bom: [{ materialId: "mat-ink-plst-wht", qtyPerGarment: 0.02, uom: "kg" }] });
    await techPackRepo.update(PACK, { bom: [{ materialId: "mat-sf-plain", qtyPerGarment: 1, uom: "pcs" }, { materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
    const table = await openCost(PACK);
    expect(await within(table).findByText("Plastisol print ink, white")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Ember" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Bone" })).toBeNull();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("no note for a flat BOM, and the caption and headers are unchanged", async () => {
    const table = await openCost("tp-pace-tee-v1");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Material", "Quantity", "Unit", "Rate (INR)", "Rate source", "Amount"]);
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("the caption and headers are unchanged with a semi-finished line", async () => {
    await hoodieWithPanel();
    const table = await openCost(HOODIE);
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Material", "Quantity", "Unit", "Rate (INR)", "Rate source", "Amount"]);
  });

  it("an explode problem (cycle) shows as a warning flag and the pack still renders", async () => {
    await addMaterial("mat-cyc-a", { kind: "semi-finished", code: "SF-CYC-A", name: "Cycle A", uom: "pcs", bom: [{ materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
    await addMaterial("mat-cyc-b", { kind: "semi-finished", code: "SF-CYC-B", name: "Cycle B", uom: "pcs", bom: [{ materialId: "mat-cyc-a", qtyPerGarment: 1, uom: "pcs" }] });
    await materialRepo.update("mat-cyc-a", { bom: [{ materialId: "mat-cyc-b", qtyPerGarment: 1, uom: "pcs" }] });
    await techPackRepo.update(PACK, { bom: [{ materialId: "mat-cyc-a", qtyPerGarment: 1, uom: "pcs" }, { materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
    const table = await openCost(PACK);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Cycle A is made from itself (Cycle A → Cycle B → Cycle A)");
    expect(within(table).getByText("Printed care label")).toBeInTheDocument();
    expect(within(table).queryByText(/Cycle/)).toBeNull();
    const sheet = await domainSheet(PACK, undefined);
    expect(fact("Materials total")).toBe(paise(sheet.totals.materials));
  });

  it("an explode problem (no materials list yet) shows as a flag", async () => {
    await addMaterial("mat-empty", { kind: "semi-finished", code: "SF-EMPTY", name: "Empty panel", uom: "pcs", bom: [] });
    await techPackRepo.update(PACK, { bom: [{ materialId: "mat-empty", qtyPerGarment: 1, uom: "pcs" }, { materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
    await openCost(PACK);
    expect(await screen.findByRole("alert")).toHaveTextContent("Empty panel has no materials list yet");
  });

  it("a flag built from an explode sentence does not read with a double full stop", async () => {
    await addMaterial("mat-empty", { kind: "semi-finished", code: "SF-EMPTY", name: "Empty panel", uom: "pcs", bom: [] });
    await techPackRepo.update(PACK, { bom: [{ materialId: "mat-empty", qtyPerGarment: 1, uom: "pcs" }, { materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
    await openCost(PACK);
    expect((await screen.findByRole("alert")).textContent).not.toContain("..");
  });
});

describe("Tech pack rows use the material's own unit (E40.4)", () => {
  it("a new row is saved in the chosen material's unit, metres or kilos, and an older row keeps its quantity", async () => {
    await techPackRepo.update(PACK, { bom: [{ materialId: "mat-jer-bone", qtyPerGarment: 0.3, uom: "m" }] });
    as(<TechPackForm id={PACK} />);
    await waitFor(() => expect(byId("bom-uom-0")).toHaveTextContent("kg"));
    for (const [i, option, unit] of [[1, "Cotton twill 240 gsm · Bone", "m"], [2, "Single jersey 180 gsm · Ember", "kg"]] as const) {
      fireEvent.click(screen.getByRole("button", { name: "Add a material" }));
      expect(byId(`bom-uom-${i}`).textContent).toBe("-");
      await chooseLater(`bom-mat-${i}`, option);
      expect(byId(`bom-uom-${i}`).textContent).toBe(unit);
      change(`bom-qty-${i}`, "0.5");
    }
    fireEvent.click(screen.getByRole("button", { name: "Save the draft" }));
    await waitFor(async () =>
      expect((await techPackRepo.get(PACK))!.bom).toEqual([
        { materialId: "mat-jer-bone", qtyPerGarment: 0.3, uom: "kg" },
        { materialId: "mat-twl-bone", qtyPerGarment: 0.5, uom: "m" },
        { materialId: "mat-jer-ember", qtyPerGarment: 0.5, uom: "kg" },
      ]),
    );
  });
});
