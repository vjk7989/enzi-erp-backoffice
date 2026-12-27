import { MaterialSchema } from "@enzi/domain";
import { OrderSchema, type Order } from "@enzi/domain/sales/order";
import { PurchaseOrderSchema, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { ReorderLevelSchema, reorderLevelProblems, type ReorderLevel, type SuggestedBuy } from "@enzi/domain/procurement/suggested-buy";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { makeQueryClient } from "@/src/data/providers";
import levelsSeed from "@/src/data/seed/buying/reorder-levels.json";
import posSeed from "@/src/data/seed/buying/purchase-orders.json";
import materials from "@/src/data/seed/materials.json";
import ordersSeed from "@/src/data/seed/selling/orders.json";
import shippedSeed from "@/src/data/seed/selling/orders-shipped.json";

import { companyOf, ownerOf, reorderLevelRepo, useSuggestedBuys } from "./data";

const KEY = "enzi:v1:buying-reorder-levels";
const PO_KEY = "enzi:v2:purchase-orders";
const ORDER_KEY = "enzi:v1:sales-orders";
const MATERIAL_KEY = "enzi:v2:materials";
const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
type Raw = Omit<ReorderLevel, "createdAt" | "updatedAt">;
const raw = levelsSeed as Raw[];
const seed = raw.map((r) => ReorderLevelSchema.parse({ ...r, ...stamp }));

const EXPECTED: [string, string, number][] = [
  ["loc-bhiwandi|mat-jer-ember", "reorder-level", 1967],
  ["loc-bhiwandi|mat-try-charcoal", "reorder-level", 970],
  ["loc-bhiwandi|mat-lbl-wov-main", "reorder-level", 3500],
  ["loc-bhiwandi|mat-pkg-polymailer", "reorder-level", 3000],
  ["loc-bhiwandi|mat-gar-pace-tee", "reorder-level", 1563],
];
const brief = (ls: readonly SuggestedBuy[]) => ls.map((l) => [l.id, l.source, l.qty]);

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: makeQueryClient() }, children);

async function settle() {
  const { result } = renderHook(() => useSuggestedBuys(), { wrapper });
  await waitFor(() => expect(result.current.isPending).toBe(false));
  return result.current;
}

const storeLevels = (patch: (l: ReorderLevel) => ReorderLevel) =>
  localStorage.setItem(KEY, JSON.stringify(seed.map(patch)));

const seedPos = () => (posSeed as unknown as Omit<PurchaseOrder, "createdAt" | "updatedAt">[]).map((p) => PurchaseOrderSchema.parse({ ...p, ...stamp }));
const template = () => seedPos().find((p) => p.id === "po-in-000219")!;
function poFor(status: PurchaseOrder["status"], materialId: string, qty: number, deliverToId = "loc-bhiwandi", uom: "kg" | "m" = "kg"): PurchaseOrder {
  const t = template();
  return PurchaseOrderSchema.parse({
    ...t,
    id: `po-in-test-${status}-${qty}`,
    number: "PO-IN-009999",
    status,
    deliverToId,
    lines: [{ ...t.lines[0], id: "po-in-test-l1", materialId, qty, uom, receivedQty: 0, invoicedQty: 0 }],
  });
}
/** Open seed POs already deliver this much single jersey Ember to Bhiwandi: 800 m at 4.6 m/kg, in kg. */
const SEED_ON_ORDER = 173.913;
const storePos = (...extra: PurchaseOrder[]) => localStorage.setItem(PO_KEY, JSON.stringify([...seedPos(), ...extra]));

beforeEach(() => {
  localStorage.clear();
  resetAll();
});

describe("buying-reorder-levels repo (AC1)", () => {
  it("hydrates the 8 seed rows when storage is empty, stamped with the seed time", async () => {
    expect(localStorage.getItem(KEY)).toBeNull();
    const page = await reorderLevelRepo.list({ pageSize: 10_000 });
    expect(page.total).toBe(8);
    expect(page.items.map((r) => r.id).sort()).toEqual(raw.map((r) => r.id).sort());
    for (const r of page.items) expect(r.createdAt, r.id).toBe(stamp.createdAt);
  });

  it("saves under exactly enzi:v1:buying-reorder-levels", async () => {
    await reorderLevelRepo.update(raw[0].id, { min: 1400 });
    expect(localStorage.getItem(KEY)).not.toBeNull();
    expect(Object.keys(localStorage).filter((k) => k.includes("reorder-levels"))).toEqual([KEY]);
    expect((await reorderLevelRepo.get(raw[0].id))!.min).toBe(1400);
  });

  it("falls back to the seed when storage is corrupt, not an array or holds an invalid row", async () => {
    const bad = [
      "{not json",
      JSON.stringify({ a: 1 }),
      JSON.stringify("text"),
      JSON.stringify([{ id: "x" }]),
      JSON.stringify([{ ...seed[0], max: seed[0].min - 1 }]),
      JSON.stringify([{ ...seed[0], min: -1 }]),
    ];
    for (const b of bad) {
      localStorage.setItem(KEY, b);
      expect((await reorderLevelRepo.list({ pageSize: 10_000 })).total, b).toBe(8);
    }
  });

  it("a stored [] is honoured, not replaced by the seed", async () => {
    localStorage.setItem(KEY, "[]");
    expect((await reorderLevelRepo.list({ pageSize: 10_000 })).total).toBe(0);
  });

  it("new levels get the rl- prefix", async () => {
    const r = await reorderLevelRepo.create({ materialId: "mat-rib-bone", locationId: "loc-bhiwandi", min: 10, max: 20 });
    expect(r.id.startsWith("rl-")).toBe(true);
    expect(r.id.length).toBeGreaterThan("rl-".length);
    expect(raw.some((x) => x.id === r.id)).toBe(false);
  });

  it("the repo refuses max below min", async () => {
    await expect(reorderLevelRepo.create({ materialId: "mat-rib-bone", locationId: "loc-bhiwandi", min: 20, max: 19 })).rejects.toThrow();
  });
});

describe("reorder level seed (AC3, AC4, D1, D7)", () => {
  it("ids are unique, use rl- and no material + place pair repeats", () => {
    expect(new Set(raw.map((r) => r.id)).size).toBe(raw.length);
    for (const r of raw) expect(r.id, r.id).toMatch(/^rl-\d+$/);
    expect(new Set(raw.map((r) => `${r.locationId}|${r.materialId}`)).size).toBe(raw.length);
  });

  it("every level passes ReorderLevelSchema and reorderLevelProblems", () => {
    for (const r of raw) {
      expect(ReorderLevelSchema.safeParse({ ...r, ...stamp }).success, r.id).toBe(true);
      expect(reorderLevelProblems(r, raw), r.id).toEqual([]);
    }
  });

  it("every level is at loc-bhiwandi (D1) and names a known material", () => {
    const ids = new Set(materials.map((m) => m.id));
    for (const r of raw) {
      expect(r.locationId, r.id).toBe("loc-bhiwandi");
      expect(ids.has(r.materialId), r.materialId).toBe(true);
    }
  });

  it("materials are 47 (E16 adds ink and the printed panel) and the Shift Hoodie material is not seeded (D7 ruling)", () => {
    expect(materials).toHaveLength(47);
    expect(materials.some((m) => m.id === "mat-gar-shift-hoodie-ember")).toBe(false);
  });
});

describe("ownerOf / companyOf (AC2, D1)", () => {
  it("gives co-in for loc-bhiwandi", () => {
    expect(ownerOf("loc-bhiwandi")).toBe("co-in");
    expect(companyOf("loc-bhiwandi")).toBe("co-in");
  });
});

describe("useSuggestedBuys (AC2, AC3)", () => {
  it("is pending first with no lines, then gives the 5 reorder lines and no order-shortage line", async () => {
    const { result } = renderHook(() => useSuggestedBuys(), { wrapper });
    expect(result.current.isPending).toBe(true);
    expect(result.current.lines).toEqual([]);
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(Object.keys(result.current).sort()).toEqual(["isPending", "lines", "problems"]);
    expect(result.current.problems).toEqual([]);
    expect(brief(result.current.lines)).toEqual(EXPECTED);
    expect(result.current.lines.some((l) => l.source === "order-shortage")).toBe(false);
  });

  it("never shows a line while pending, and the first settled render already has all 5 lines", async () => {
    const seen: { isPending: boolean; n: number }[] = [];
    const { result } = renderHook(
      () => {
        const r = useSuggestedBuys();
        seen.push({ isPending: r.isPending, n: r.lines.length });
        return r;
      },
      { wrapper },
    );
    await waitFor(() => expect(result.current.isPending).toBe(false));
    for (const s of seen.filter((x) => x.isPending)) expect(s.n).toBe(0);
    const firstDone = seen.findIndex((x) => !x.isPending);
    expect(firstDone).toBeGreaterThan(0);
    for (const s of seen.slice(firstDone)) expect(s).toEqual({ isPending: false, n: 5 });
  });

  it("with a stored [] of levels there are no reorder lines", async () => {
    localStorage.setItem(KEY, "[]");
    const r = await settle();
    expect(r.lines.filter((l) => l.source === "reorder-level")).toEqual([]);
  });

  it("a min at exactly the position removes the line; one above keeps it (strictly below)", async () => {
    const jer = (await settle()).lines.find((l) => l.materialId === "mat-jer-ember")!;
    const position = jer.inputs.position;
    expect(position).toBe(533.913); // 440 + 173.913 - 80
    expect(jer.inputs.production).toBe(80);

    localStorage.clear();
    storeLevels((l) => (l.materialId === "mat-jer-ember" ? { ...l, min: position } : l));
    const at = await settle();
    expect(at.lines.some((l) => l.materialId === "mat-jer-ember")).toBe(false);
    expect(at.lines).toHaveLength(4);

    localStorage.clear();
    storeLevels((l) => (l.materialId === "mat-jer-ember" ? { ...l, min: position + 1 } : l));
    const above = await settle();
    expect(above.lines.find((l) => l.materialId === "mat-jer-ember")!.qty).toBe(1967);
  });

  it("lowering a level's min well below the position removes its line", async () => {
    storeLevels((l) => (l.materialId === "mat-try-charcoal" ? { ...l, min: 0 } : l));
    const r = await settle();
    expect(r.lines.map((l) => l.materialId)).not.toContain("mat-try-charcoal");
    expect(r.lines).toHaveLength(4);
  });

  it("raising a no-line level's min above its position adds a reorder line up to max", async () => {
    storeLevels((l) => (l.materialId === "mat-drw-cot-140" ? { ...l, min: 1_000_000, max: 1_000_000 } : l));
    const r = await settle();
    const drw = r.lines.find((l) => l.materialId === "mat-drw-cot-140")!;
    expect(drw).toBeDefined();
    expect(drw).toMatchObject({ id: "loc-bhiwandi|mat-drw-cot-140", source: "reorder-level", supplierId: "sup-metro", supplierFrom: "preferred" });
    expect(drw.qty).toBe(Math.ceil(1_000_000 - drw.inputs.position));
    expect(r.lines).toHaveLength(6);
  });

  it("a stored draft PO to Bhiwandi counts as on order: a small one reduces the line", async () => {
    storePos(poFor("draft", "mat-jer-ember", 100));
    const jer = (await settle()).lines.find((l) => l.materialId === "mat-jer-ember")!;
    expect(jer.inputs.onOrder).toBe(273.913); // SEED_ON_ORDER + 100
    expect(jer.qty).toBe(1867); // 2500 - 633.913 = 1866.087
  });

  it("a stored draft PO in metres counts in kilos: 460 m is the same as 100 kg (E40.4)", async () => {
    storePos(poFor("draft", "mat-jer-ember", 460, "loc-bhiwandi", "m"));
    const jer = (await settle()).lines.find((l) => l.materialId === "mat-jer-ember")!;
    expect(jer).toMatchObject({ uom: "kg", qty: 1867, inputs: { onOrder: 273.913, position: 633.913 } });
    expect(jer.why).toContain("273.913 on order, 80 for production, position 633.913 kg");
  });

  it("a stored draft PO that lifts the position to min removes the line", async () => {
    const min = (l: ReorderLevel) => (l.materialId === "mat-jer-ember" ? { ...l, min: 1499.913 } : l);
    storeLevels(min);
    storePos(poFor("draft", "mat-jer-ember", 966)); // 533.913 + 966 = 1499.913 = min
    const r = await settle();
    expect(r.lines.some((l) => l.materialId === "mat-jer-ember")).toBe(false);
    expect(r.lines).toHaveLength(4);

    localStorage.clear();
    storeLevels(min);
    storePos(poFor("draft", "mat-jer-ember", 965.99)); // one hundredth short
    const jer = (await settle()).lines.find((l) => l.materialId === "mat-jer-ember")!;
    expect(jer.inputs.position).toBe(1499.903);
    expect(jer.qty).toBe(1001); // 2500 - 1499.903 = 1000.097
  });

  it("a cancelled PO does not count as on order", async () => {
    storePos(poFor("cancelled", "mat-jer-ember", 1000));
    const jer = (await settle()).lines.find((l) => l.materialId === "mat-jer-ember")!;
    expect(jer.qty).toBe(1967);
    expect(jer.inputs.onOrder).toBe(SEED_ON_ORDER);
  });

  it("a draft PO delivering elsewhere does not count at Bhiwandi", async () => {
    storePos(poFor("draft", "mat-jer-ember", 1000, "loc-kavya"));
    const jer = (await settle()).lines.find((l) => l.materialId === "mat-jer-ember")!;
    expect(jer.qty).toBe(1967);
  });

  it("a stored waiting web order for a garment style + colour with no stock adds an order-shortage line", async () => {
    const garment = MaterialSchema.parse({
      id: "mat-gar-test-ember",
      kind: "garment",
      code: "GAR-TEST-EMB",
      name: "Test Hoodie, stitched",
      colour: "Ember",
      uom: "pcs",
      hsn: "6110",
      needsSample: false,
      styleCode: "test-hoodie",
      colourCode: "ember",
      preferredSupplierId: "sup-kavya",
      ...stamp,
    });
    localStorage.setItem(MATERIAL_KEY, JSON.stringify([...materials.map((m) => ({ ...m, ...stamp })), garment]));
    const base = OrderSchema.parse({ ...(ordersSeed[0] as object), ...stamp }) as Order;
    const waiting: Order = OrderSchema.parse({
      ...base,
      id: "ord-test-01",
      number: "ENZ-109999",
      lines: [
        { skuId: "sku-test-hoodie-ember-xxl", qty: 2, unitPrice: 3999, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 },
        { skuId: "sku-test-hoodie-ember-m", qty: 1, unitPrice: 3999, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 },
      ],
    });
    const all = [...ordersSeed, ...shippedSeed].map((o) => ({ ...(o as object), ...stamp }));
    localStorage.setItem(ORDER_KEY, JSON.stringify([...all, waiting]));
    const r = await settle();
    const line = r.lines.find((l) => l.materialId === "mat-gar-test-ember")!;
    expect(line).toBeDefined();
    expect(line).toMatchObject({ id: "loc-bhiwandi|mat-gar-test-ember", source: "order-shortage", qty: 3, supplierId: "sup-kavya", supplierFrom: "preferred" });
    expect(line.inputs).toMatchObject({ ready: 0, inspection: 0, onTheWay: 0, onOrder: 0, waiting: 3, position: -3 });
    expect(line.inputs.min).toBeUndefined();
    expect(line.why).toContain("ENZ-109999");
    expect(line.why).toContain("M 1, XXL 2");
    expect(brief(r.lines.filter((l) => l.source === "reorder-level"))).toEqual(EXPECTED);
  });

  it("the same order fully cancelled adds no order-shortage line", async () => {
    const garment = MaterialSchema.parse({
      id: "mat-gar-test-ember", kind: "garment", code: "GAR-TEST-EMB", name: "Test Hoodie, stitched", colour: "Ember", uom: "pcs",
      hsn: "6110", needsSample: false, styleCode: "test-hoodie", colourCode: "ember", ...stamp,
    });
    localStorage.setItem(MATERIAL_KEY, JSON.stringify([...materials.map((m) => ({ ...m, ...stamp })), garment]));
    const base = OrderSchema.parse({ ...(ordersSeed[0] as object), ...stamp }) as Order;
    const cancelled = OrderSchema.parse({
      ...base,
      id: "ord-test-02",
      number: "ENZ-109998",
      lines: [{ skuId: "sku-test-hoodie-ember-xxl", qty: 2, unitPrice: 3999, reservedQty: 0, shippedQty: 0, cancelledQty: 2, returnedQty: 0 }],
    });
    const all = [...ordersSeed, ...shippedSeed].map((o) => ({ ...(o as object), ...stamp }));
    localStorage.setItem(ORDER_KEY, JSON.stringify([...all, cancelled]));
    const r = await settle();
    expect(r.lines.some((l) => l.materialId === "mat-gar-test-ember")).toBe(false);
    expect(brief(r.lines)).toEqual(EXPECTED);
  });
});
