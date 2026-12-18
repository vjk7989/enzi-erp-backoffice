// E16.6 edges: the multi-level BOM and stage-list seed (D9) holds together across explode, cost, plan and create.
import { FxRateSchema, MaterialSchema } from "@enzi/domain";
import { PriceListSchema } from "@enzi/domain/procurement/price-list";
import { PurchaseOrderSchema } from "@enzi/domain/procurement/purchase-order";
import type { Actor } from "@enzi/domain/procurement/requisition";
import { StyleSchema } from "@enzi/domain/product/style";
import { bomTreeProblem, explodeBom } from "@enzi/domain/production/bom";
import { consumptionPlan } from "@enzi/domain/production/close-out";
import { costSheet } from "@enzi/domain/production/costing";
import { ProductionOrderSchema, createProductionOrder, defaultPlan, planProblems } from "@enzi/domain/production/order";
import { isStandard, stagesOf, styleStageLists } from "@enzi/domain/production/stages";
import { TechPackSchema, validateContent } from "@enzi/domain/production/tech-pack";
import { beforeEach, describe, expect, it } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { materialRepo } from "@/src/modules/buying/materials/data";

import fx from "./fx.json";
import rawPos from "./buying/purchase-orders.json";
import rawPrices from "./buying/price-lists.json";
import rawOrders from "./making/production-orders.json";
import rawPacks from "./making/tech-packs.json";
import rawMaterials from "./materials.json";
import rawStyles from "./stock/styles.json";
import users from "./users.json";

const STAMP = { createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" };
const materials = rawMaterials.map((m) => MaterialSchema.parse({ ...m, ...STAMP }));
const styles = rawStyles.map((s) => StyleSchema.parse({ ...s, ...STAMP }));
const packs = rawPacks.map((p) => TechPackSchema.parse({ ...p, ...STAMP }));
const pos = rawPos.map((p) => PurchaseOrderSchema.parse({ ...p, ...STAMP }));
const priceLists = rawPrices.map((p) => PriceListSchema.parse({ ...p, ...STAMP }));
const fxRates = fx.map((r) => FxRateSchema.parse({ ...r, ...STAMP }));
const hoodie = packs.find((p) => p.id === "tp-shift-hoodie-v1")!;
const hoodieStyle = styles.find((s) => s.id === "sty-shift-hoodie")!;
const tee = styles.find((s) => s.id === "sty-pace-tee")!;
const brief = (ls: { materialId: string; qty: number }[]) => ls.map((l) => [l.materialId, l.qty]);
const NEW_IDS = ["mat-ink-plst-wht", "mat-sf-prt-panel"];

describe("material ids, codes and BOMs (AC 1, 2, 5)", () => {
  it("every material id and every code is unique", () => {
    expect(new Set(materials.map((m) => m.id)).size).toBe(materials.length);
    expect(new Set(materials.map((m) => m.code)).size).toBe(materials.length);
  });

  it("the panel BOM only names materials that exist, none of them semi-finished", () => {
    const ids = new Map(materials.map((m) => [m.id, m]));
    const panel = ids.get("mat-sf-prt-panel")!;
    expect(panel.bom?.length).toBe(3);
    for (const l of panel.bom!) {
      expect(ids.has(l.materialId), l.materialId).toBe(true);
      expect(ids.get(l.materialId)!.kind, l.materialId).not.toBe("semi-finished");
    }
  });

  it("no seeded material other than the panel carries a bom", () => {
    expect(materials.filter((m) => m.bom !== undefined).map((m) => m.id)).toEqual(["mat-sf-prt-panel"]);
    expect(materials.filter((m) => m.kind === "semi-finished").map((m) => m.id)).toEqual(["mat-sf-prt-panel"]);
  });

  it("the ink carries hsn 3215 and only the fields other trims use", () => {
    const ink = materials.find((m) => m.id === "mat-ink-plst-wht")!;
    expect(ink.hsn).toBe("3215");
    expect(ink.bom).toBeUndefined();
    const trimKeys = new Set(rawMaterials.filter((m) => m.kind === "trim" && m.id !== ink.id).flatMap((m) => Object.keys(m)));
    for (const k of Object.keys(rawMaterials.find((m) => m.id === ink.id)!)) expect(trimKeys.has(k), k).toBe(true);
  });
});

describe("every seeded tech pack (AC 5, AC 6)", () => {
  it.each(packs.map((p) => [p.id, p] as const))("%s passes validateContent and bomTreeProblem", (_, p) => {
    expect(validateContent(p)).toBeNull();
    expect(bomTreeProblem(p.bom, materials, { startLevel: 1 })).toBeNull();
  });

  it("only the hoodie names the panel", () => {
    expect(packs.filter((p) => p.bom.some((l) => l.materialId === "mat-sf-prt-panel")).map((p) => p.id)).toEqual(["tp-shift-hoodie-v1"]);
  });
});

describe("hoodie explosion (AC 3, 5)", () => {
  it("bone gives exactly the pinned lines in order, each in the leaf's unit", () => {
    const r = explodeBom(hoodie.bom, "bone", materials);
    expect(r.problem).toBeNull();
    expect(r.lines).toEqual([
      { materialId: "mat-try-bone", uom: "kg", qty: 0.747 },
      { materialId: "mat-rib-bone", uom: "kg", qty: 0.08 },
      { materialId: "mat-drw-cot-140", uom: "pcs", qty: 1 },
      { materialId: "mat-lbl-care", uom: "pcs", qty: 1 },
      { materialId: "mat-ink-plst-wht", uom: "kg", qty: 0.022 },
    ]);
  });

  it("ember gives exactly the pinned lines in order; bone fabric is the body only", () => {
    const r = explodeBom(hoodie.bom, "ember", materials);
    expect(r.problem).toBeNull();
    expect(r.lines).toEqual([
      { materialId: "mat-try-bone", uom: "kg", qty: 0.62 },
      { materialId: "mat-rib-bone", uom: "kg", qty: 0.08 },
      { materialId: "mat-drw-cot-140", uom: "pcs", qty: 1 },
      { materialId: "mat-lbl-care", uom: "pcs", qty: 1 },
      { materialId: "mat-try-ember", uom: "kg", qty: 0.127 },
      { materialId: "mat-ink-plst-wht", uom: "kg", qty: 0.022 },
    ]);
  });

  it("no colour keeps only the uncoloured lines (no try-ember, no panel tricot)", () => {
    const r = explodeBom(hoodie.bom, undefined, materials);
    expect(r.problem).toBeNull();
    expect(brief(r.lines)).toEqual([
      ["mat-try-bone", 0.62],
      ["mat-rib-bone", 0.08],
      ["mat-drw-cot-140", 1],
      ["mat-lbl-care", 1],
      ["mat-ink-plst-wht", 0.022],
    ]);
  });

  it("a colour the panel does not know gives the same as no colour", () => {
    expect(explodeBom(hoodie.bom, "charcoal", materials)).toEqual(explodeBom(hoodie.bom, undefined, materials));
  });

  it("never lists the panel itself", () => {
    for (const c of ["bone", "ember", undefined]) {
      expect(explodeBom(hoodie.bom, c, materials).lines.some((l) => l.materialId === "mat-sf-prt-panel"), String(c)).toBe(false);
    }
  });
});

describe("hoodie cost sheet (AC 5)", () => {
  const sheet = (colourCode: string) =>
    costSheet({ techPack: hoodie, materials, priceLists, fxRates, style: hoodieStyle, date: "2026-12-18", colourCode });

  it.each(["bone", "ember"])("%s: no panel line, the ink is a line, totals are finite", (c) => {
    const s = sheet(c);
    expect(s.lines.some((l) => l.materialId === "mat-sf-prt-panel")).toBe(false);
    expect(s.lines.some((l) => l.name === "Printed front panel")).toBe(false);
    const ink = s.lines.find((l) => l.materialId === "mat-ink-plst-wht")!;
    expect(ink).toMatchObject({ name: "Plastisol print ink, white", uom: "kg" });
    expect(ink.qty).toBeCloseTo(0.02244, 6);
    for (const [k, v] of Object.entries(s.totals)) if (v !== null) expect(Number.isFinite(v), k).toBe(true);
    expect(s.totals.cmt).toBe(260);
    expect(s.flags.some((f) => /semi-finished|cycle|loop/i.test(f))).toBe(false);
  });

  it("ember costs try-ember, bone does not", () => {
    expect(sheet("ember").lines.some((l) => l.materialId === "mat-try-ember")).toBe(true);
    expect(sheet("bone").lines.some((l) => l.materialId === "mat-try-ember")).toBe(false);
  });
});

describe("hoodie consumption plan (AC 5)", () => {
  const plan = (colourCode: string, receivedGood: number) =>
    consumptionPlan({ order: { colourCode }, techPack: hoodie, receivedGood, issuedByMaterial: {}, fabricBy: "enzi", materials });

  it("100 bone pieces plan the ink with both shrinkages (100 x 1.02 x 0.02 x 1.10)", () => {
    const rows = plan("bone", 100);
    expect(rows.find((r) => r.materialId === "mat-ink-plst-wht")).toMatchObject({ uom: "kg", planned: 2.244, supplier: "enzi" });
    expect(rows.find((r) => r.materialId === "mat-try-bone")!.planned).toBe(74.73);
    expect(rows.some((r) => r.materialId === "mat-sf-prt-panel")).toBe(false);
  });

  it("100 ember pieces plan try-ember at 12.73 kg", () => {
    expect(plan("ember", 100).find((r) => r.materialId === "mat-try-ember")!.planned).toBe(12.73);
  });

  it("0 pieces plan 0 ink, with no variance", () => {
    expect(plan("bone", 0).find((r) => r.materialId === "mat-ink-plst-wht")).toMatchObject({ planned: 0, variancePct: null });
  });
});

describe("Pace Tee alternate list (AC 4, 5)", () => {
  it("lists Standard first, then With embroidery", () => {
    const lists = styleStageLists(tee);
    expect(lists.map((l) => [l.key, l.name])).toEqual([
      ["standard", "Standard"],
      ["alternate", "With embroidery"],
    ]);
    expect(isStandard(lists[0].stages)).toBe(true);
  });

  it("defaultPlan over the alternate list is valid and has every stage", () => {
    const alt = styleStageLists(tee)[1].stages;
    const plan = defaultPlan("2027-02-15", alt);
    expect(planProblems(plan, alt)).toEqual([]);
    expect(Object.keys(plan).sort()).toEqual(["cut", "embroidery", "exFactory", "final", "finish", "pack", "stitch"]);
  });

  it("createProductionOrder with stageList alternate on the seeded Pace Tee succeeds and copies the list", () => {
    const po = pos.find((p) => p.number === "PO-IN-000222")!;
    const material = materials.find((m) => m.id === "mat-gar-pace-tee")!;
    const pack = packs.find((p) => p.id === "tp-pace-tee-v1")!;
    const alt = styleStageLists(tee)[1].stages;
    const user: Actor = { id: "u-sourcing", name: "sourcing", role: "sourcing" };
    const existing = rawOrders.map((o) => ProductionOrderSchema.parse({ ...o, ...STAMP }));
    const r = createProductionOrder(
      {
        po,
        poLineId: po.lines[0].id,
        material,
        style: tee,
        stageList: "alternate",
        techPack: pack,
        bulkSampleApproved: true,
        fabricBy: "enzi",
        sizeRatio: [
          { size: "S", qty: 300 },
          { size: "M", qty: 500 },
          { size: "L", qty: 400 },
        ],
        plan: defaultPlan("2027-02-15", alt),
        existing,
      },
      { user, at: "2026-12-18T10:00:00.000Z" },
    );
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
    if (!r.ok) return;
    expect(r.patch.stages).toEqual(alt);
    expect(r.patch.supply).toBe("to-stock");
    expect(r.patch.number).toBe("PRD-000005");
  });
});

describe("seeded production orders (Migration)", () => {
  it.each(rawOrders.map((o) => [o.id, o] as const))("%s parses, reads as Standard and has no supply", (_, o) => {
    const parsed = ProductionOrderSchema.safeParse({ ...o, ...STAMP });
    expect(parsed.success).toBe(true);
    expect(isStandard(stagesOf(parsed.data!))).toBe(true);
    expect("supply" in o).toBe(false);
    expect(parsed.data!.supply).toBeUndefined();
  });
});

describe("seed loader (Migration)", () => {
  beforeEach(() => {
    localStorage.clear();
    resetAll();
  });

  it("an empty store serves the 44 seeded materials, both new ones included", async () => {
    const page = await materialRepo.list({ pageSize: 100 });
    expect(page.total).toBe(44);
    for (const id of NEW_IDS) expect(await materialRepo.get(id), id).toBeDefined();
    expect((await materialRepo.get("mat-sf-prt-panel"))!.bom).toHaveLength(3);
  });
});

describe("no real names in the new seed text (R10)", () => {
  it("the new materials, the panel line and the alternate list name no seeded person", () => {
    const strings = (x: unknown): string[] =>
      typeof x === "string" ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === "object" ? Object.values(x).flatMap(strings) : [];
    const text = [
      ...rawMaterials.filter((m) => NEW_IDS.includes(m.id)),
      rawPacks.find((p) => p.id === "tp-shift-hoodie-v1")!.bom.at(-1),
      rawStyles.find((s) => s.id === "sty-pace-tee")!.altStages,
    ]
      .flatMap(strings)
      .join(" ")
      .toLowerCase();
    const tokens = users.flatMap((u) => u.name.toLowerCase().split(/\s+/));
    for (const t of tokens) expect(text.split(/[^a-z]+/).includes(t), t).toBe(false);
  });
});
