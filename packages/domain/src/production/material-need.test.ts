import { describe, expect, it } from "vitest";
import type { Material } from "../masters";
import { suggestBuys } from "../procurement/suggested-buy";
import { productionNeeds } from "./material-need";

const t = "2026-06-01T00:00:00.000Z";
const LOC = "loc-bhiwandi";
const mat = (o: Partial<Material> & { id: string }): Material => ({ createdAt: t, updatedAt: t, kind: "fabric", code: o.id.toUpperCase(), name: o.id, uom: "kg", ...o });
const materials = [mat({ id: "jer" }), mat({ id: "try" }), mat({ id: "trim", uom: "pcs" }), mat({ id: "gar", kind: "garment", uom: "pcs" }), mat({ id: "semi", kind: "semi-finished", name: "Semi" })];
const pack = (bom: { materialId: string; qtyPerGarment: number }[]) => ({ id: "tp", bom: bom.map((b) => ({ ...b, uom: "kg" })) });
const order = (o: Record<string, unknown> = {}) =>
  ({ number: "PRD-000001", poId: "po1", status: "planned", fabricBy: "enzi", colourCode: "ember", techPackId: "tp", sizeRatio: [{ size: "M", qty: 300 }, { size: "L", qty: 200 }], ...o }) as never;
const po = (o: Record<string, unknown> = {}) =>
  ({ id: "po1", status: "sent", deliverToId: LOC, lines: [{ qty: 500 }], components: [{ materialId: "jer", qtyPerUnit: 0.28, uom: "kg" }], issues: [{ id: "i", lines: [{ materialId: "jer", qty: 60 }], by: "x", at: t }], ...o }) as never;
const run = (over: { orders?: unknown[]; pos?: unknown[]; techPacks?: unknown[] } = {}) =>
  productionNeeds({ orders: [order()], pos: [po()], techPacks: [pack([{ materialId: "jer", qtyPerGarment: 0.28 }])], materials, ...over } as never);

describe("productionNeeds", () => {
  it("is the exploded need less what was issued", () => {
    expect(run()).toEqual({ needs: [{ materialId: "jer", locationId: LOC, qty: 80, orders: ["PRD-000001"] }], problems: [] });
  });
  it("sums per place and material with sorted order numbers", () => {
    const orders = [order({ number: "PRD-000003", poId: "po2" }), order({ number: "PRD-000002" })];
    const r = run({ orders, pos: [po({ issues: [] }), po({ id: "po2", issues: [] })] });
    expect(r.needs).toEqual([{ materialId: "jer", locationId: LOC, qty: 280, orders: ["PRD-000002", "PRD-000003"] }]);
  });
  it.each([
    ["fabric by factory", { fabricBy: "factory" }, {}],
    ["closed order", { status: "closed" }, {}],
    ["cancelled PO", {}, { status: "cancelled" }],
    ["received PO", {}, { status: "received" }],
    ["closed PO", {}, { status: "closed" }],
  ])("%s gives nothing", (_n, o, p) => expect(run({ orders: [order(o)], pos: [po(p)] })).toEqual({ needs: [], problems: [] }));
  it("over-issued gives nothing, never negative", () => {
    expect(run({ pos: [po({ issues: [{ id: "i", lines: [{ materialId: "jer", qty: 500 }], by: "x", at: t }] })] }).needs).toEqual([]);
  });
  it("skips a leaf that is not on the components", () => {
    const techPacks = [pack([{ materialId: "jer", qtyPerGarment: 0.28 }, { materialId: "trim", qtyPerGarment: 1 }])];
    expect(run({ techPacks }).needs.map((n) => n.materialId)).toEqual(["jer"]);
  });
  it("skips a garment leaf", () => {
    const r = run({ techPacks: [pack([{ materialId: "gar", qtyPerGarment: 1 }])], pos: [po({ components: [{ materialId: "gar", qtyPerUnit: 1, uom: "pcs" }], issues: [] })] });
    expect(r.needs).toEqual([]);
  });
  it("names a missing tech pack and keeps the other orders", () => {
    const r = run({ orders: [order({ number: "PRD-000003", techPackId: "none" }), order({ number: "PRD-000002", poId: "po2" })], pos: [po(), po({ id: "po2" })] });
    expect(r.problems).toEqual(["PRD-000003 is left out of production needs: its tech pack is not loaded."]);
    expect(r.needs[0].orders).toEqual(["PRD-000002"]);
  });
  it("names an explode problem and keeps the other orders", () => {
    const r = run({ orders: [order({ number: "PRD-000003", techPackId: "bad" }), order({ number: "PRD-000002", poId: "po2" })], pos: [po(), po({ id: "po2" })], techPacks: [pack([{ materialId: "jer", qtyPerGarment: 0.28 }]), { id: "bad", bom: [{ materialId: "semi", qtyPerGarment: 1, uom: "kg" }] }] });
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toMatch(/^PRD-000003 is left out of production needs: .+/);
    expect(r.needs[0].orders).toEqual(["PRD-000002"]);
  });
});

describe("suggestBuys with needs", () => {
  const need = (qty: number, orders = ["PRD-000002"]) => [{ materialId: "jer", locationId: LOC, qty, orders }];
  const b = (o: Record<string, unknown>) =>
    suggestBuys({ levels: [], materials: [mat({ id: "jer" })], suppliers: [], ledger: [], pos: [], orders: [], priceLists: [], today: "2026-06-15", ownerOf: () => "co-in", ...o } as never);
  const ready = (qty: number) => [{ skuId: "jer", locationId: LOC, state: "ready", ownerId: "co-in", qty, kind: "receipt", at: "2026-06-10T10:00:00.000Z" }];

  it("without needs nothing changes", () => expect(b({ ledger: ready(100) })).toEqual([]));
  it("no level: ready 100, need 300 buys 200 as a production need", () => {
    const [l] = b({ ledger: ready(100), needs: [{ materialId: "jer", locationId: LOC, qty: 300, orders: ["PRD-000002", "PRD-000003"] }] });
    expect(l).toMatchObject({ source: "bom-shortage", qty: 200, inputs: { production: 300, position: -200 } });
    expect(l.why).toBe("Production PRD-000002, PRD-000003 need 300 kg not yet issued; 100 ready; 0 on order.");
  });
  it("one order says needs", () => expect(b({ ledger: ready(0), needs: need(5) })[0].why).toContain("PRD-000002 needs 5 kg"));
  it("level: ready 200, need 400 gives position -200, qty 2,700", () => {
    const [l] = b({ levels: [{ materialId: "jer", locationId: LOC, min: 1500, max: 2500 }], ledger: ready(200), needs: need(400) });
    expect(l).toMatchObject({ source: "bom-shortage", qty: 2700, inputs: { position: -200 } });
  });
  it("level, covered supply stays a reorder line with the production part", () => {
    const [l] = b({ levels: [{ materialId: "jer", locationId: LOC, min: 1500, max: 2500 }], ledger: ready(1240), needs: need(80) });
    expect(l).toMatchObject({ source: "reorder-level", qty: 1340, inputs: { production: 80, position: 1160 } });
    expect(l.why).toContain("1,240 ready, 0 on order, 80 for production, position 1,160 kg");
  });
  it("a draft PO on order covers the need", () => {
    const po = { status: "draft", supplierId: "s", deliverToId: LOC, orderDate: "2026-06-01", createdAt: t, lines: [{ id: "l", materialId: "jer", qty: 300, uom: "kg", rate: 1, taxPct: 0, tolerancePct: 0, dueDate: "2026-07-01", receivedQty: 0, invoicedQty: 0 }] };
    expect(b({ ledger: ready(0), pos: [po], needs: need(300) })).toEqual([]);
  });
  it("no production field when there is no need, no -0", () => {
    const [l] = b({ levels: [{ materialId: "jer", locationId: LOC, min: 10, max: 20 }], ledger: ready(0), needs: need(0) });
    expect(l.inputs).not.toHaveProperty("production");
    expect(Object.is(l.inputs.position, -0)).toBe(false);
  });
});
