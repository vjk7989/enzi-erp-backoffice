// E16.8 edges: the "Made from" fieldset on the material form (ids, buttons that must not submit, cycles, depth,
// shrinkage, colours, switching kind, combined errors, the activity line, old materials). AC: epic E16 §3 E16.8, ADR-070.
import type { Material } from "@enzi/domain";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { activityRepo } from "@/src/data/activity";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { techPackRepo } from "../../making/tech-packs/data";
import { TechPackForm } from "../../making/tech-packs/form";
import { materialRepo } from "./data";
import { MaterialForm } from "./material-form";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

beforeEach(() => {
  resetAll();
  localStorage.removeItem(SESSION_KEY);
  push.mockClear();
});

const ui = (id?: string) => render(<MaterialForm id={id} />, { wrapper: AppProviders });
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const change = (id: string, value: string) => fireEvent.change(byId(id), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save material" }));
const choose = async (trigger: HTMLElement, option: string) => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" });
};
const chooseKind = (kind: string) => choose(screen.getByRole("combobox", { name: "Kind" }), kind);
const snapshot = async () => JSON.stringify((await materialRepo.list({ pageSize: 10_000 })).items);
const add = (id: string, m: Partial<Material> & Pick<Material, "kind" | "code" | "name" | "uom">) => materialRepo.createWithId(id, m as never);

const SHRINK = "Shrinkage must be 0 or more and below 100 %.";
const PANEL_ID = "mat-edge-panel";
const panel = () =>
  add(PANEL_ID, {
    kind: "semi-finished",
    code: "SF-EDGE-PANEL",
    name: "Printed panel",
    uom: "pcs",
    needsSample: false,
    bom: [
      { materialId: "mat-jer-bone", qtyPerGarment: 0.4, uom: "kg", shrinkagePct: 4 },
      { materialId: "mat-rib-bone", qtyPerGarment: 0.1, uom: "kg", shrinkagePct: 4 },
      { materialId: "mat-jer-ember", qtyPerGarment: 0.05, uom: "kg", shrinkagePct: 10 },
    ],
  });
const openPanel = async () => {
  await panel();
  ui(PANEL_ID);
  await screen.findByText("Made from");
  // Wait for the material list so the Select triggers show their names.
  await waitFor(() => expect(byId("sf-mat-0").textContent).not.toBe(""));
  return snapshot();
};
const refusedWith = async (sentence: string, before: string) => {
  save();
  expect(await screen.findByText(sentence)).toBeInTheDocument();
  expect(await snapshot()).toBe(before);
  expect(push).not.toHaveBeenCalled();
};

/** Fills a new semi-finished item with one line: the care label, 1 pcs. */
async function newSemiFinished(name = "Neck collar", code = "SF-COLLAR") {
  ui();
  await screen.findByRole("button", { name: "Save material" });
  change("m-name", name);
  change("m-code", code);
  await chooseKind("semi-finished");
  fireEvent.click(screen.getByRole("button", { name: "Add a material" }));
  await choose(byId("sf-mat-0"), "Printed care label");
  change("sf-qty-0", "1");
}

describe("Made from fieldset (AC 1)", () => {
  it("is a group named by the legend with sf-mat/qty/uom/col/shr-i ids on each line", async () => {
    await openPanel();
    const group = screen.getByRole("group", { name: "Made from" });
    expect(group.tagName).toBe("FIELDSET");
    for (let i = 0; i < 3; i++)
      for (const p of ["mat", "qty", "uom", "col", "shr"]) expect(within(group).getByLabelText(/./, { selector: `#sf-${p}-${i}` })).toBeInTheDocument();
    expect(document.getElementById("sf-mat-3")).toBeNull();
    expect(document.getElementById("bom-mat-0")).toBeNull();
  });

  it("a new material starts as fabric with no fieldset; semi-finished shows it with no lines and one Add button", async () => {
    ui();
    await screen.findByRole("button", { name: "Save material" });
    expect(screen.queryByRole("group", { name: "Made from" })).toBeNull();
    await chooseKind("semi-finished");
    const group = screen.getByRole("group", { name: "Made from" });
    expect(document.getElementById("sf-mat-0")).toBeNull();
    expect(within(group).getAllByRole("button", { name: "Add a material" })).toHaveLength(1);
  });

  it.each(["fabric", "trim", "packaging", "garment"])("kind %s hides the fieldset", async (kind) => {
    await openPanel();
    await chooseKind(kind);
    expect(screen.queryByRole("group", { name: "Made from" })).toBeNull();
    expect(document.getElementById("sf-mat-0")).toBeNull();
  });
});

describe("Add a material and Remove do not submit the form", () => {
  it("Add a material appends a blank line: no write, no navigation, no error shown", async () => {
    const before = await openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Add a material" }));
    expect(byId("sf-mat-3")).not.toBeNull();
    expect(byId("sf-qty-3")).toHaveValue("");
    expect(byId("sf-shr-3")).toHaveValue("");
    // A submit would have refused the blank line and shown an alert.
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(await snapshot()).toBe(before);
  });

  it("Remove drops the line on screen only: no write, no navigation", async () => {
    const before = await openPanel();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    expect(document.getElementById("sf-mat-2")).toBeNull();
    expect(byId("sf-shr-1")).toHaveValue("10");
    await new Promise((r) => setTimeout(r, 30));
    expect(push).not.toHaveBeenCalled();
    expect(await snapshot()).toBe(before);
    expect((await materialRepo.get(PANEL_ID))?.bom).toHaveLength(3);
  });

  it("Remove on every line then nothing else: still no write (the empty-list refusal only comes on Save)", async () => {
    const before = await openPanel();
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(await snapshot()).toBe(before);
  });

  it("the tech pack form's Add a material and Remove still change rows only, without saving", async () => {
    localStorage.setItem(SESSION_KEY, "usr-kabir");
    render(<TechPackForm id="tp-pace-tee-v2" />, { wrapper: AppProviders });
    await screen.findByRole("button", { name: "Save the draft" });
    const before = JSON.stringify(await techPackRepo.get("tp-pace-tee-v2"));
    const rows = () => document.querySelectorAll("[id^='bom-mat-']").length;
    const start = rows();
    fireEvent.click(screen.getByRole("button", { name: "Add a material" }));
    expect(rows()).toBe(start + 1);
    // The tech pack form has other Remove buttons; take the one in the BOM row.
    const removeBomRow = (i: number) => {
      let el: HTMLElement | null = byId(`bom-shr-${i}`);
      while (el && within(el).queryByRole("button", { name: "Remove" }) === null) el = el.parentElement;
      fireEvent.click(within(el!).getByRole("button", { name: "Remove" }));
    };
    removeBomRow(0);
    removeBomRow(0);
    expect(rows()).toBe(start - 1);
    await new Promise((r) => setTimeout(r, 30));
    expect(push).not.toHaveBeenCalled();
    expect(JSON.stringify(await techPackRepo.get("tp-pace-tee-v2"))).toBe(before);
    // Only the shared BomRows buttons changed; the tech pack form's own measurement buttons are not in a <form>.
    expect(screen.getByRole("button", { name: "Add a material" })).toHaveAttribute("type", "button");
  });

  it("the material form's buttons are type=button; Save is the only submit", async () => {
    await openPanel();
    for (const b of screen.getAllByRole("button", { name: /^(Add a material|Remove)$/ })) expect(b).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Save material" })).toHaveAttribute("type", "submit");
  });
});

describe("Cycles and depth (AC 2, 5)", () => {
  it("two levels: editing B to point at A, which already uses B, is refused with the names", async () => {
    await add("mat-inner", { kind: "semi-finished", code: "SF-INNER", name: "Inner panel", uom: "pcs", bom: [{ materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
    await add("mat-outer", { kind: "semi-finished", code: "SF-OUTER", name: "Outer panel", uom: "pcs", bom: [{ materialId: "mat-inner", qtyPerGarment: 1, uom: "pcs" }] });
    ui("mat-inner");
    await screen.findByText("Made from");
    await waitFor(() => expect(byId("sf-mat-0").textContent).not.toBe(""));
    const before = await snapshot();
    await choose(byId("sf-mat-0"), "Outer panel · semi-finished");
    await refusedWith("Inner panel is made from itself (Inner panel → Outer panel → Inner panel).", before);
  });

  it("the item being edited is offered in its own picker (the domain refuses the cycle, not the list)", async () => {
    await openPanel();
    fireEvent.keyDown(byId("sf-mat-0"), { key: "Enter" });
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(names.filter((n) => n === "Printed panel · semi-finished")).toHaveLength(1);
  });

  describe("depth: the item's own lines are level 2, more than 6 refused", () => {
    // Deep k is made from Deep k+1; Deep 7 is made from the care label.
    const chain = async () => {
      await add("mat-deep-7", { kind: "semi-finished", code: "SF-D7", name: "Deep 7", uom: "pcs", bom: [{ materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }] });
      for (let k = 6; k >= 1; k--)
        await add(`mat-deep-${k}`, { kind: "semi-finished", code: `SF-D${k}`, name: `Deep ${k}`, uom: "pcs", bom: [{ materialId: `mat-deep-${k + 1}`, qtyPerGarment: 1, uom: "pcs" }] });
    };

    it("7 levels (panel, Deep 3 … Deep 7, care label) is refused at the care label", async () => {
      await chain();
      const before = await openPanel();
      await choose(byId("sf-mat-0"), "Deep 3 · semi-finished");
      await refusedWith("The materials list is more than 6 levels deep at Printed care label.", before);
    });

    it("exactly 6 levels (panel, Deep 4 … Deep 7, care label) is saved", async () => {
      await chain();
      await openPanel();
      await choose(byId("sf-mat-0"), "Deep 4 · semi-finished");
      save();
      await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
      expect((await materialRepo.get(PANEL_ID))?.bom?.[0].materialId).toBe("mat-deep-4");
    });
  });

  it("a line with no material chosen is refused with its own sentence", async () => {
    const before = await openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Add a material" }));
    await refusedWith("Choose a material for every line of the materials list.", before);
  });

  it.each(["", "0", "-1", "abc"])("a quantity of %j is refused and nothing is written", async (qty) => {
    const before = await openPanel();
    change("sf-qty-1", qty);
    await refusedWith("Each material needs a quantity above 0.", before);
  });

  it("a line pointing at a semi-finished item with an empty list is refused", async () => {
    await add("mat-empty", { kind: "semi-finished", code: "SF-EMPTY", name: "Empty cuff", uom: "pcs", bom: [] });
    const before = await openPanel();
    await choose(byId("sf-mat-0"), "Empty cuff · semi-finished");
    await refusedWith("Empty cuff has no materials list yet.", before);
  });
});

describe("Shrinkage on semi-finished lines (same as the tech pack form)", () => {
  it.each([
    ["", undefined],
    ["   ", undefined],
    ["0", 0],
    ["99.5", 99.5],
    [" 5 ", 5],
  ])("accepts %j and stores %j", async (value, stored) => {
    await openPanel();
    change("sf-shr-0", value);
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const bom = (await materialRepo.get(PANEL_ID))?.bom;
    expect(bom?.[0].shrinkagePct).toBe(stored);
    expect(bom?.[0].materialId).toBe("mat-jer-bone");
  });

  it.each(["0x10", "100", "-1", "1e1", "abc", "100.0001"])("refuses %j with the sentence and writes nothing", async (value) => {
    const before = await openPanel();
    change("sf-shr-0", value);
    await refusedWith(SHRINK, before);
  });

  it("refuses a bad shrinkage on the last line too", async () => {
    const before = await openPanel();
    change("sf-shr-2", "150");
    await refusedWith(SHRINK, before);
  });
});

describe("Colours (AC 1)", () => {
  it("offers All colours and every style colour once, by name", async () => {
    await openPanel();
    fireEvent.keyDown(byId("sf-col-0"), { key: "Enter" });
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(names).toEqual(["All colours", "Ember", "Bone", "Charcoal", "Sage", "Navy", "Stone"]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("a line coloured Bone is saved with colourCode bone; All colours lines carry no colourCode", async () => {
    await openPanel();
    expect(byId("sf-col-0")).toHaveTextContent("All colours");
    await choose(byId("sf-col-0"), "Bone");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const bom = (await materialRepo.get(PANEL_ID))?.bom;
    expect(bom?.[0].colourCode).toBe("bone");
    expect(bom?.[1]).not.toHaveProperty("colourCode");
    expect(bom?.[2]).not.toHaveProperty("colourCode");
  });

  it("a stored colour line shows its colour name when the item is edited", async () => {
    await add("mat-col", { kind: "semi-finished", code: "SF-COL", name: "Coloured cuff", uom: "pcs", bom: [{ materialId: "mat-rib-bone", qtyPerGarment: 0.1, uom: "kg", colourCode: "navy" }] });
    ui("mat-col");
    await screen.findByText("Made from");
    await waitFor(() => expect(byId("sf-col-0")).toHaveTextContent("Navy"));
  });
});

describe("Switching kind (AC 1, 5)", () => {
  it("a new semi-finished item with lines switched to fabric before saving stores no bom", async () => {
    await newSemiFinished();
    await chooseKind("fabric");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    const row = (await materialRepo.list({ pageSize: 10_000 })).items.find((m) => m.code === "SF-COLLAR");
    expect(row?.kind).toBe("fabric");
    expect(row).not.toHaveProperty("bom");
  });

  it("an existing panel switched to trim loses bom in storage (key gone)", async () => {
    await openPanel();
    await chooseKind("trim");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const row = await materialRepo.get(PANEL_ID);
    expect(row?.kind).toBe("trim");
    expect(row).not.toHaveProperty("bom");
  });

  it("switching back to semi-finished in the same session shows the same lines again (state kept, only saving drops them)", async () => {
    await openPanel();
    change("sf-shr-2", "12");
    await chooseKind("trim");
    expect(screen.queryByRole("group", { name: "Made from" })).toBeNull();
    await chooseKind("semi-finished");
    expect(screen.getByRole("group", { name: "Made from" })).toBeInTheDocument();
    expect([0, 1, 2].map((i) => (byId(`sf-shr-${i}`) as HTMLInputElement).value)).toEqual(["4", "4", "12"]);
    expect(document.getElementById("sf-mat-3")).toBeNull();
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await materialRepo.get(PANEL_ID))?.bom?.map((b) => b.shrinkagePct)).toEqual([4, 4, 12]);
  });

  it("a fabric switched to semi-finished with no lines is refused with its name", async () => {
    ui("mat-jer-ember");
    await screen.findByDisplayValue("FAB-JER-EMB");
    const before = await snapshot();
    await chooseKind("semi-finished");
    const name = (byId("m-name") as HTMLInputElement).value;
    await refusedWith(`${name} has no materials list yet.`, before);
  });
});

describe("Errors (AC 2)", () => {
  it("a field error and a materials list problem show together, and nothing is written", async () => {
    const before = await openPanel();
    change("m-code", "   ");
    change("sf-shr-0", "100");
    save();
    expect(await screen.findByText(SHRINK)).toBeInTheDocument();
    expect(byId("m-code")).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById("m-code-error")).not.toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(await snapshot()).toBe(before);
    expect(push).not.toHaveBeenCalled();
  });

  it("the list error sits inside the Made from fieldset", async () => {
    await openPanel();
    change("sf-shr-0", "100");
    save();
    const group = screen.getByRole("group", { name: "Made from" });
    expect(await within(group).findByRole("alert")).toHaveTextContent(SHRINK);
  });

  it("the list error describes the Made from fieldset (aria-describedby, accessibility)", async () => {
    await openPanel();
    change("sf-shr-0", "100");
    save();
    await screen.findByText(SHRINK);
    expect(screen.getByRole("group", { name: "Made from" })).toHaveAccessibleDescription(SHRINK);
  });

  it("the list error clears after a good save attempt is fixed", async () => {
    await openPanel();
    change("sf-shr-0", "100");
    save();
    await screen.findByText(SHRINK);
    change("sf-shr-0", "5");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(screen.queryByText(SHRINK)).toBeNull();
  });
});

describe("New semi-finished item (AC 2)", () => {
  it("writes one record with its line and one activity line 'Added Neck collar'", async () => {
    const count = (await materialRepo.list({ pageSize: 10_000 })).items.length;
    await newSemiFinished();
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    const items = (await materialRepo.list({ pageSize: 10_000 })).items;
    expect(items).toHaveLength(count + 1);
    const row = items.find((m) => m.code === "SF-COLLAR")!;
    expect(row.kind).toBe("semi-finished");
    expect(row.bom).toEqual([{ materialId: "mat-lbl-care", qtyPerGarment: 1, uom: "pcs" }]);
    const acts = (await activityRepo.list({ pageSize: 10_000 })).items.filter((a) => a.recordType === "material" && a.recordId === row.id);
    expect(acts.map((a) => a.text)).toEqual(["Added Neck collar"]);
  });
});

describe("Made from rows use the material's own unit (E40.4)", () => {
  const notes = () => screen.queryAllByText(/^Quantity is per garment in/).map((x) => x.textContent);

  it("the unit follows the chosen material and is text, not a choice", async () => {
    ui();
    await screen.findByRole("button", { name: "Save material" });
    await chooseKind("semi-finished");
    fireEvent.click(screen.getByRole("button", { name: "Add a material" }));
    expect(byId("sf-uom-0")).toHaveTextContent(/^-$/);
    expect(notes()).toEqual([]);
    for (const [option, unit] of [["Single jersey 180 gsm · Bone", "kg"], ["Cotton twill 240 gsm · Bone", "m"], ["Printed care label", "pcs"]]) {
      await choose(byId("sf-mat-0"), option);
      expect(byId("sf-uom-0").textContent, option).toBe(unit);
    }
    expect(within(screen.getByRole("group", { name: "Made from" })).queryByRole("combobox", { name: "Unit" })).toBeNull();
  });

  it("only the older row with another unit says so; saving gives it the material's unit and leaves its quantity and the other rows", async () => {
    await panel();
    const bom = (await materialRepo.get(PANEL_ID))!.bom!;
    await materialRepo.update(PANEL_ID, { bom: bom.map((l, i) => (i === 1 ? { ...l, uom: "m" as const } : l)) });
    ui(PANEL_ID);
    await waitFor(() => expect(byId("sf-uom-1")).toHaveTextContent("kg"));
    expect(notes()).toEqual(["Quantity is per garment in kg"]);
    expect((await materialRepo.get(PANEL_ID))!.bom![1].uom).toBe("m"); // opening writes nothing
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/materials"));
    expect((await materialRepo.get(PANEL_ID))!.bom).toEqual(bom);
  });

  it("the material's own unit is labelled as the one it is kept in", async () => {
    ui("mat-jer-ember");
    await screen.findByDisplayValue("FAB-JER-EMB");
    expect(screen.getByRole("combobox", { name: "Unit we keep it in" })).toHaveTextContent("kg");
    expect(screen.getByText("Stock and cost count in this unit. Orders can use another one.")).toBeInTheDocument();
    expect(screen.queryByText("Unit we order in")).toBeNull();
  });
});

describe("Old materials", () => {
  it("a material without bom edits and saves without gaining a bom key", async () => {
    ui("mat-jer-ember");
    await screen.findByDisplayValue("FAB-JER-EMB");
    change("m-gsm", "190");
    save();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const row = await materialRepo.get("mat-jer-ember");
    expect(row?.gsm).toBe(190);
    expect(row).not.toHaveProperty("bom");
    const acts = (await activityRepo.list({ pageSize: 10_000 })).items.filter((a) => a.recordId === "mat-jer-ember");
    expect(acts.map((a) => a.text)).toEqual(["Edited the material"]);
  });
});
