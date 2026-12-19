import { describe, expect, it } from "vitest";
import type { Material } from "../masters";
import { suggestBuys, type SuggestBuysInput } from "../procurement/suggested-buy";
import { productionNeeds, type MaterialNeed } from "./material-need";

// E17.1 edge cases (§2.1 R1-R6, §6 E17.1 AC 1-5). Built from the diff and the AC only.
const t = "2026-06-01T00:00:00.000Z";
const LOC = "loc-bhiwandi";
const mat = (o: Partial<Material> & { id: string }): Material => ({ createdAt: t, updatedAt: t, kind: "fabric", code: o.id.toUpperCase(), name: o.id, uom: "kg", ...o });
const materials: Material[] = [
  mat({ id: "jer" }),
  mat({ id: "jer-bone" }),
  mat({ id: "try" }),
  mat({ id: "trim", kind: "trim", uom: "pcs" }),
  mat({ id: "gar", kind: "garment", uom: "pcs" }),
  mat({ id: "panel", kind: "semi-finished", name: "Printed panel", uom: "pcs", bom: [{ materialId: "try", qtyPerGarment: 0.12, uom: "kg" }] }),
  mat({ id: "hollow", kind: "semi-finished", name: "Hollow part", uom: "pcs" }),
];
const pack = (id: string, bom: { materialId: string; qtyPerGarment: number; colourCode?: string }[]) => ({ id, bom: bom.map((b) => ({ uom: "kg", ...b })) });
const JER_PACK = pack("tp", [{ materialId: "jer", qtyPerGarment: 0.28 }]);
/** 500 pieces: 0.28 × 500 = 140 kg of jer. */
const order = (o: Record<string, unknown> = {}) =>
  ({ number: "PRD-000001", poId: "po1", status: "planned", fabricBy: "enzi", colourCode: "ember", techPackId: "tp", sizeRatio: [{ size: "M", qty: 300 }, { size: "L", qty: 200 }], ...o }) as never;
const issue = (materialId: string, qty: number) => ({ id: `i-${materialId}-${qty}`, lines: [{ materialId, qty }], by: "x", at: t });
const po = (o: Record<string, unknown> = {}) =>
  ({ id: "po1", status: "sent", deliverToId: LOC, lines: [{ qty: 500 }], components: [{ materialId: "jer", qtyPerUnit: 0.28, uom: "kg" }], issues: [issue("jer", 60)], ...o }) as never;
const run = (over: { orders?: unknown[]; pos?: unknown[]; techPacks?: unknown[] } = {}) =>
  productionNeeds({ orders: [order()], pos: [po()], techPacks: [JER_PACK], materials, ...over } as never);
const EMPTY = { needs: [], problems: [] };

describe("productionNeeds R1: which orders count", () => {
  it("fabricBy factory gives nothing; enzi and mixed both count 140 − 60 = 80", () => {
    expect(run({ orders: [order({ fabricBy: "factory" })] })).toEqual(EMPTY);
    for (const fabricBy of ["enzi", "mixed"]) expect(run({ orders: [order({ fabricBy })] }).needs, fabricBy).toEqual([{ materialId: "jer", locationId: LOC, qty: 80, orders: ["PRD-000001"] }]);
  });

  it.each(["cancelled", "received", "closed"])("a %s job-work PO gives nothing and no problem", (status) => {
    expect(run({ pos: [po({ status })] })).toEqual(EMPTY);
  });

  it.each(["draft", "sent", "in-production", "materials-issued", "partly-received"])("a %s job-work PO is open and counts", (status) => {
    expect(run({ pos: [po({ status })] }).needs.map((n) => n.qty)).toEqual([80]);
  });

  it("a closed or draft production order gives nothing; planned and in-production count", () => {
    expect(run({ orders: [order({ status: "closed" })] })).toEqual(EMPTY);
    expect(run({ orders: [order({ status: "draft" })] })).toEqual(EMPTY);
    expect(run({ orders: [order({ status: "in-production" })] }).needs.map((n) => n.qty)).toEqual([80]);
  });

  it("an order whose job-work PO is missing gives nothing and no problem", () => {
    expect(run({ orders: [order({ poId: "po-gone" })] })).toEqual(EMPTY);
  });

  it("empty input gives empty output", () => {
    expect(productionNeeds({ orders: [], pos: [], techPacks: [], materials: [] })).toEqual(EMPTY);
  });
});

describe("productionNeeds R2: need per material", () => {
  it("over-issue gives no need, never negative, and issued exactly to the need gives none either", () => {
    expect(run({ pos: [po({ issues: [issue("jer", 140)] })] })).toEqual(EMPTY);
    expect(run({ pos: [po({ issues: [issue("jer", 200)] })] })).toEqual(EMPTY);
  });

  it("one unit short of fully issued still counts (boundary), rounded to 3 dp and never -0", () => {
    const [n] = run({ pos: [po({ issues: [issue("jer", 139), issue("jer", 0.99)] })] }).needs;
    expect(n.qty).toBe(0.01);
    const tiny = run({ techPacks: [pack("tp", [{ materialId: "jer", qtyPerGarment: 0.0001 }])], pos: [po({ issues: [] })] }).needs;
    expect(tiny).toEqual([{ materialId: "jer", locationId: LOC, qty: 0.05, orders: ["PRD-000001"] }]);
    for (const x of [...tiny, n]) expect(Object.is(x.qty, -0)).toBe(false);
  });

  it("a leaf not among the PO components is skipped, and a component that is not a leaf adds nothing", () => {
    const techPacks = [pack("tp", [{ materialId: "jer", qtyPerGarment: 0.28 }, { materialId: "trim", qtyPerGarment: 1 }])];
    const pos = [po({ components: [{ materialId: "jer", qtyPerUnit: 0.28, uom: "kg" }, { materialId: "try", qtyPerUnit: 1, uom: "kg" }] })];
    expect(run({ techPacks, pos }).needs.map((x) => x.materialId)).toEqual(["jer"]);
  });

  it("a leaf of another colour never counts, even when it is on the components", () => {
    const techPacks = [pack("tp", [{ materialId: "jer", qtyPerGarment: 0.28, colourCode: "ember" }, { materialId: "jer-bone", qtyPerGarment: 0.28, colourCode: "bone" }])];
    const pos = [po({ components: [{ materialId: "jer", qtyPerUnit: 0.28, uom: "kg" }, { materialId: "jer-bone", qtyPerUnit: 0.28, uom: "kg" }] })];
    expect(run({ techPacks, pos }).needs).toEqual([{ materialId: "jer", locationId: LOC, qty: 80, orders: ["PRD-000001"] }]);
  });

  it("a garment leaf is skipped even when it is on the components", () => {
    const techPacks = [pack("tp", [{ materialId: "gar", qtyPerGarment: 1 }, { materialId: "jer", qtyPerGarment: 0.28 }])];
    const pos = [po({ components: [{ materialId: "gar", qtyPerUnit: 1, uom: "pcs" }, { materialId: "jer", qtyPerUnit: 0.28, uom: "kg" }] })];
    expect(run({ techPacks, pos }).needs.map((x) => x.materialId)).toEqual(["jer"]);
  });

  it("a leaf reached through a semi-finished part counts: 0.12 × 500 = 60 kg of try", () => {
    const r = run({ techPacks: [pack("tp", [{ materialId: "panel", qtyPerGarment: 1 }])], pos: [po({ components: [{ materialId: "try", qtyPerUnit: 0.12, uom: "kg" }], issues: [] })] });
    expect(r).toEqual({ needs: [{ materialId: "try", locationId: LOC, qty: 60, orders: ["PRD-000001"] }], problems: [] });
  });

  it("an order with no pieces gives no need", () => {
    expect(run({ orders: [order({ sizeRatio: [] })] })).toEqual(EMPTY);
  });
});

describe("productionNeeds R3: where and how it sums", () => {
  it("two orders on two POs to one place sum into one key with the order numbers sorted", () => {
    const orders = [order({ number: "PRD-000010", poId: "po2" }), order({ number: "PRD-000002" })];
    const r = run({ orders, pos: [po(), po({ id: "po2", issues: [issue("jer", 100)] })] });
    expect(r.needs).toEqual([{ materialId: "jer", locationId: LOC, qty: 80 + 40, orders: ["PRD-000002", "PRD-000010"] }]);
  });

  it("different deliverToId places give separate keys, each with only its own order", () => {
    const orders = [order({ number: "PRD-000001" }), order({ number: "PRD-000002", poId: "po2" })];
    const r = run({ orders, pos: [po(), po({ id: "po2", deliverToId: "loc-tiruppur", issues: [] })] });
    expect(r.needs).toHaveLength(2);
    expect(r.needs).toEqual(
      expect.arrayContaining([
        { materialId: "jer", locationId: LOC, qty: 80, orders: ["PRD-000001"] },
        { materialId: "jer", locationId: "loc-tiruppur", qty: 140, orders: ["PRD-000002"] },
      ]),
    );
  });
});

describe("productionNeeds R4: problems", () => {
  it("names an explode problem with the exact R4 sentence while the other orders still count", () => {
    const techPacks = [JER_PACK, pack("bad", [{ materialId: "hollow", qtyPerGarment: 1 }])];
    const orders = [order({ number: "PRD-000003", techPackId: "bad", poId: "po3" }), order({ number: "PRD-000002" })];
    const r = run({ orders, techPacks, pos: [po(), po({ id: "po3" })] });
    expect(r.problems).toEqual(["PRD-000003 is left out of production needs: Hollow part has no materials list yet."]);
    expect(r.needs).toEqual([{ materialId: "jer", locationId: LOC, qty: 80, orders: ["PRD-000002"] }]);
  });

  it("a missing tech pack gives the R4 sentence; problems come in order-number order", () => {
    const orders = [order({ number: "PRD-000009", techPackId: "gone" }), order({ number: "PRD-000004", techPackId: "gone" })];
    expect(run({ orders })).toEqual({
      needs: [],
      problems: ["PRD-000004 is left out of production needs: its tech pack is not loaded.", "PRD-000009 is left out of production needs: its tech pack is not loaded."],
    });
  });

  it("an order that does not count raises no problem, even with its tech pack missing", () => {
    expect(run({ orders: [order({ status: "closed", techPackId: "gone" }), order({ number: "PRD-000002", fabricBy: "factory", techPackId: "gone" })] })).toEqual(EMPTY);
  });
});

describe("suggestBuys with needs (R5, R6)", () => {
  const ready = (qty: number, materialId = "jer") => ({ skuId: materialId, locationId: LOC, state: "ready", ownerId: "co-in", qty, kind: "receipt", at: "2026-06-10T10:00:00.000Z" });
  const need = (qty: number, orders = ["PRD-000002"], o: Partial<MaterialNeed> = {}): MaterialNeed => ({ materialId: "jer", locationId: LOC, qty, orders, ...o });
  const b = (o: Record<string, unknown>) =>
    suggestBuys({ levels: [], materials: [mat({ id: "jer" })], suppliers: [], ledger: [], pos: [], orders: [], priceLists: [], today: "2026-06-15", ownerOf: () => "co-in", ...o } as unknown as SuggestBuysInput);
  const LEVEL = [{ materialId: "jer", locationId: LOC, min: 1500, max: 2500 }];

  it("bom-shortage with no level: ready 100, need 300 → 200, no min, R6 plural sentence", () => {
    const [l, ...rest] = b({ ledger: [ready(100)], needs: [need(300, ["PRD-000002", "PRD-000003"])] });
    expect(rest).toEqual([]);
    expect(l).toMatchObject({ source: "bom-shortage", qty: 200, inputs: { ready: 100, onOrder: 0, waiting: 0, production: 300, position: -200 } });
    expect(l.inputs.min).toBeUndefined();
    expect(l.why).toBe("Production PRD-000002, PRD-000003 need 300 kg not yet issued; 100 ready; 0 on order.");
  });

  it("no level: supply exactly equal to the need gives no line; one short gives a line of 1", () => {
    expect(b({ ledger: [ready(300)], needs: [need(300)] })).toEqual([]);
    expect(b({ ledger: [ready(299)], needs: [need(300)] }).map((l) => [l.source, l.qty])).toEqual([["bom-shortage", 1]]);
  });

  it("level plus need flips the source to bom-shortage: 1,500-2,500, ready 200, need 400 → position −200, qty 2,700", () => {
    const [l] = b({ levels: LEVEL, ledger: [ready(200)], needs: [need(400)] });
    expect(l).toMatchObject({ source: "bom-shortage", qty: 2700, inputs: { production: 400, position: -200, min: 1500, max: 2500 } });
    expect(l.why).toBe("Production PRD-000002 needs 400 kg not yet issued; 200 ready; 0 on order.");
  });

  it("R6: one order says 'needs', two say 'need'", () => {
    expect(b({ needs: [need(5, ["PRD-000007"])] })[0].why).toBe("Production PRD-000007 needs 5 kg not yet issued; 0 ready; 0 on order.");
    expect(b({ needs: [need(5, ["PRD-000007", "PRD-000008"])] })[0].why).toBe("Production PRD-000007, PRD-000008 need 5 kg not yet issued; 0 ready; 0 on order.");
  });

  it("with a level, waiting + need equal to supply stays reorder-level with 'N for production' after 'waiting in orders'", () => {
    const [l] = b({ levels: LEVEL, ledger: [ready(1240)], needs: [need(1240)] });
    expect(l.source).toBe("reorder-level");
    expect(l.inputs).toMatchObject({ production: 1240, position: 0 });
    expect(l.why).toMatch(/^Below reorder level: 1,240 ready, 0 on order, 1,240 for production, position 0 kg; minimum 1,500, maximum 2,500\./);
  });

  it("order-shortage still wins over a production need when waiting is above supply", () => {
    const hoodie = mat({ id: "mat-gar-hoodie", kind: "garment", uom: "pcs", styleCode: "shift-hoodie", colourCode: "ember" });
    const orders = [{ number: "ENZ-100231", lines: [{ skuId: "sku-shift-hoodie-ember-xxl", qty: 2, unitPrice: 1, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 }] }];
    const [l] = b({ materials: [hoodie], orders, needs: [need(5, ["PRD-000002"], { materialId: "mat-gar-hoodie" })] });
    expect(l).toMatchObject({ source: "order-shortage", qty: 7, inputs: { waiting: 2, production: 5, position: -7 } });
    expect(l.why).toMatch(/^Orders ENZ-100231 wait for 2 pieces/);
  });

  it("a draft PO for the material on order covers the need and clears the line; a smaller one leaves the rest", () => {
    const draft = (qty: number) => ({ status: "draft", supplierId: "s", deliverToId: LOC, orderDate: "2026-06-01", createdAt: t, lines: [{ id: "l", materialId: "jer", qty, uom: "kg", rate: 1, taxPct: 0, tolerancePct: 0, dueDate: "2026-07-01", receivedQty: 0, invoicedQty: 0 }] });
    expect(b({ ledger: [ready(100)], pos: [draft(200)], needs: [need(300)] })).toEqual([]);
    const [l] = b({ ledger: [ready(100)], pos: [draft(150)], needs: [need(300)] });
    expect(l).toMatchObject({ source: "bom-shortage", qty: 50, inputs: { onOrder: 150 } });
    expect(l.why).toBe("Production PRD-000002 needs 300 kg not yet issued; 100 ready; 150 on order.");
  });

  it("a need at another place, a zero need or an empty needs list changes nothing at this place", () => {
    const plain = b({ levels: LEVEL, ledger: [ready(1240)] });
    expect(b({ levels: LEVEL, ledger: [ready(1240)], needs: [need(500, ["PRD-000002"], { locationId: "loc-tiruppur" })] }).filter((l) => l.locationId === LOC)).toEqual(plain);
    expect(b({ levels: LEVEL, ledger: [ready(1240)], needs: [need(0)] })).toEqual(plain);
    expect(b({ levels: LEVEL, ledger: [ready(1240)], needs: [] })).toEqual(plain);
    expect(plain[0].inputs).not.toHaveProperty("production");
  });
});
