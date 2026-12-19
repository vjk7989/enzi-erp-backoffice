// E16.6: the demo seed for multi-level BOM and stage lists (D9). Pins the exploded hoodie numbers.
import { MaterialSchema } from "@enzi/domain";
import { bomTreeProblem, explodeBom, semiFinishedProblems } from "@enzi/domain/production/bom";
import { ProductionOrderSchema } from "@enzi/domain/production/order";
import { isStandard, stagesOf, styleStageLists, styleStageProblems } from "@enzi/domain/production/stages";
import { TechPackSchema, validateContent } from "@enzi/domain/production/tech-pack";
import { StyleSchema } from "@enzi/domain/product/style";
import { describe, expect, it } from "vitest";

import reorderLevels from "./buying/reorder-levels.json";
import orders from "./making/production-orders.json";
import packs from "./making/tech-packs.json";
import rawMaterials from "./materials.json";
import rawStyles from "./stock/styles.json";

const STAMP = { createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" };
const materials = rawMaterials.map((m) => MaterialSchema.parse({ ...m, ...STAMP }));
const styles = rawStyles.map((s) => StyleSchema.parse({ ...s, ...STAMP }));
const byId = (id: string) => materials.find((m) => m.id === id)!;
const hoodie = TechPackSchema.parse({ ...packs.find((p) => p.id === "tp-shift-hoodie-v1")!, ...STAMP });
const brief = (ls: { materialId: string; qty: number }[]) => ls.map((l) => [l.materialId, l.qty]);

describe("E16 materials (AC 1, 2, 5)", () => {
  it("there are 47 materials and both new ones parse", () => {
    expect(materials).toHaveLength(47);
    expect(new Set(materials.map((m) => m.id)).size).toBe(47);
  });

  it("the ink is a white plastisol trim in kg from Metro", () => {
    expect(byId("mat-ink-plst-wht")).toMatchObject({
      kind: "trim",
      code: "INK-PLST-WHT",
      name: "Plastisol print ink, white",
      uom: "kg",
      preferredSupplierId: "sup-metro",
    });
  });

  it("the printed panel is semi-finished, has no supplier and a valid list", () => {
    const p = byId("mat-sf-prt-panel");
    expect(p).toMatchObject({ kind: "semi-finished", code: "SF-PRT-PANEL", name: "Printed front panel", uom: "pcs" });
    expect(p.preferredSupplierId).toBeUndefined();
    expect(p.bom).toEqual([
      { materialId: "mat-try-bone", qtyPerGarment: 0.12, uom: "kg", colourCode: "bone", shrinkagePct: 4 },
      { materialId: "mat-try-ember", qtyPerGarment: 0.12, uom: "kg", colourCode: "ember", shrinkagePct: 4 },
      { materialId: "mat-ink-plst-wht", qtyPerGarment: 0.02, uom: "kg", shrinkagePct: 10 },
    ]);
    expect(semiFinishedProblems(p, materials)).toBeNull();
  });
});

describe("E16 hoodie tech pack (AC 3, 5)", () => {
  it("gained the panel line; status unchanged", () => {
    expect(hoodie.status).toBe("in-review");
    expect(hoodie.bom.at(-1)).toEqual({ materialId: "mat-sf-prt-panel", qtyPerGarment: 1, uom: "pcs", shrinkagePct: 2 });
    expect(hoodie.bom).toHaveLength(5);
  });

  it("is valid content with a valid tree", () => {
    expect(validateContent(hoodie)).toBeNull();
    expect(bomTreeProblem(hoodie.bom, materials, { startLevel: 1 })).toBeNull();
  });

  it("explodes Bone to raw materials", () => {
    const r = explodeBom(hoodie.bom, "bone", materials);
    expect(r.problem).toBeNull();
    expect(brief(r.lines)).toEqual([
      ["mat-try-bone", 0.747],
      ["mat-rib-bone", 0.08],
      ["mat-drw-cot-140", 1],
      ["mat-lbl-care", 1],
      ["mat-ink-plst-wht", 0.022],
    ]);
  });

  it("explodes Ember to raw materials", () => {
    const r = explodeBom(hoodie.bom, "ember", materials);
    expect(r.problem).toBeNull();
    expect(brief(r.lines)).toEqual([
      ["mat-try-bone", 0.62],
      ["mat-rib-bone", 0.08],
      ["mat-drw-cot-140", 1],
      ["mat-lbl-care", 1],
      ["mat-try-ember", 0.127],
      ["mat-ink-plst-wht", 0.022],
    ]);
  });
});

describe("E16 stage lists (AC 4, 5)", () => {
  it("the Pace Tee has Standard and With embroidery, both valid", () => {
    const tee = styles.find((s) => s.id === "sty-pace-tee")!;
    expect(styleStageProblems(tee)).toEqual([]);
    expect(styleStageLists(tee).map((l) => l.name)).toEqual(["Standard", "With embroidery"]);
    expect(styleStageLists(tee)[1].stages).toEqual([
      { name: "cut", mode: "in-house", minutes: 3 },
      { name: "embroidery", mode: "job-work", minutes: 6 },
      { name: "stitch", mode: "in-house", minutes: 14 },
      { name: "finish", mode: "in-house", minutes: 4 },
      { name: "pack", mode: "in-house", minutes: 2 },
    ]);
  });

  it("no other style has stages", () => {
    for (const s of styles.filter((x) => x.id !== "sty-pace-tee")) {
      expect(s.stages, s.id).toBeUndefined();
      expect(s.altStages, s.id).toBeUndefined();
    }
    expect(styles.find((s) => s.id === "sty-pace-tee")!.stages).toBeUndefined();
  });

  it("all 4 production orders parse and read as Standard", () => {
    expect(orders).toHaveLength(4);
    for (const o of orders) {
      expect(ProductionOrderSchema.safeParse({ ...o, ...STAMP }).success, o.id).toBe(true);
      expect(isStandard(stagesOf(o as { stages?: undefined })), o.id).toBe(true);
    }
  });
});

describe("E16 buying stays put (AC 5)", () => {
  it("no reorder level names the new materials, and neither is a garment, so suggested buys gain no line", () => {
    const ids = new Set(["mat-ink-plst-wht", "mat-sf-prt-panel"]);
    expect(reorderLevels.filter((r) => ids.has(r.materialId))).toEqual([]);
    for (const id of ids) expect(byId(id).kind).not.toBe("garment");
  });
});
