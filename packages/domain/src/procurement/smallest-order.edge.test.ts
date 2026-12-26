// E34.1 edges (R1, R2, ADR-250): the supplier's smallest order raises a suggested buy.
import { describe, expect, it } from "vitest";
import type { Material, Supplier } from "../masters";
import { PriceListSchema, supplierMoq, type PriceListEntry } from "./price-list";
import { suggestBuys, type SuggestBuysInput } from "./suggested-buy";
import { pickProblem } from "./suggested-po";

const LOC = "loc-bhiwandi";
const TODAY = "2026-06-15";
const t = "2026-01-01T00:00:00.000Z";
const row = (o: Partial<PriceListEntry> = {}): PriceListEntry => ({ id: "p", createdAt: t, updatedAt: t, supplierId: "sup-a", materialId: "mat", rate: 90, currency: "INR", validFrom: "2026-01-01", ...o });

type Case = { ready?: number; min?: number; max?: number; uom?: Material["uom"]; preferred?: string } & Partial<SuggestBuysInput>;
/** The spec's example unless told otherwise: position 180, maximum 500, need 320, bought from sup-a in metres. */
const suggest = (rows: Partial<PriceListEntry>[], { ready = 180, min = 200, max = 500, uom = "m", preferred = "sup-a", ...o }: Case = {}) =>
  suggestBuys({
    levels: [{ materialId: "mat", locationId: LOC, min, max }],
    materials: [{ id: "mat", createdAt: t, updatedAt: t, kind: "fabric", code: "MAT", name: "mat", uom, preferredSupplierId: preferred }],
    suppliers: [{ id: "sup-a" }, { id: "sup-b" }],
    ledger: [{ skuId: "mat", locationId: LOC, state: "ready", ownerId: "co-in", qty: ready, kind: "receipt", at: "2026-06-10T10:00:00.000Z" }],
    pos: [],
    orders: [],
    priceLists: rows.map((r, n) => row({ id: `p${n}`, ...r })),
    today: TODAY,
    ownerOf: () => "co-in",
    ...o,
  });
const onOrder = (qty: number, supplierId = "sup-a"): SuggestBuysInput["pos"][number] => ({
  status: "sent", supplierId, deliverToId: LOC, orderDate: "2026-06-01", createdAt: t,
  lines: [{ id: "l", materialId: "mat", qty, uom: "m", rate: 100, taxPct: 5, tolerancePct: 5, dueDate: "2026-07-01", receivedQty: 0, invoicedQty: 0 }],
});

describe("smallest order: raising the need of 320", () => {
  it.each([
    ["one below", 319, 320],
    ["equal", 320, 320],
    ["one above", 321, 321],
    ["none", undefined, 320],
  ])("%s the need", (_w, moq, qty) => {
    const [b] = suggest([{ moq }]);
    expect(b.qty).toBe(qty);
    expect(b.moq).toBe(moq);
    expect(b.why.includes("Raised")).toBe(qty > 320);
  });

  it("`why` keeps today's sentence and ends with the spec's, with Indian thousands", () => {
    const plain = suggest([{}])[0].why;
    expect(suggest([{ moq: 500 }])[0].why).toBe(`${plain} Raised from 320 to the supplier's smallest order of 500 m.`);
    expect(suggest([{ moq: 125000 }])[0].why).toBe(`${plain} Raised from 320 to the supplier's smallest order of 1,25,000 m.`);
  });

  it("uses only the chosen supplier's smallest order and rate", () => {
    const rows = [{ moq: 400, rate: 90 }, { supplierId: "sup-b", moq: 900, rate: 70 }];
    expect(suggest(rows)[0]).toMatchObject({ supplierId: "sup-a", qty: 400, moq: 400, rate: 90 });
    expect(suggest(rows, { preferred: "sup-b" })[0]).toMatchObject({ supplierId: "sup-b", qty: 900, moq: 900, rate: 70 });
  });

  it("follows the last order's supplier when the material has no known preferred one", () => {
    const [b] = suggest([{ moq: 400 }, { supplierId: "sup-b", moq: 900 }], { preferred: "sup-gone", ready: 80, pos: [onOrder(100, "sup-b")] });
    expect(b).toMatchObject({ supplierId: "sup-b", supplierFrom: "last-po", qty: 900 });
  });
});

describe("smallest order: price steps and dates", () => {
  it("reaches a price step only by raising, at the step and not one below it", () => {
    const step = { rate: 80, minQty: 500 };
    expect(suggest([{}, step])[0]).toMatchObject({ qty: 320, rate: 90 });
    expect(suggest([{ moq: 499 }, step])[0]).toMatchObject({ qty: 499, rate: 90 });
    expect(suggest([{ moq: 500 }, step])[0]).toMatchObject({ qty: 500, rate: 80 });
  });

  it("counts a row on its first and last day, not the day before or after", () => {
    const on = (o: Partial<PriceListEntry>) => supplierMoq([row({ moq: 500, ...o })], "sup-a", "mat", TODAY);
    expect(on({ validFrom: TODAY })).toBe(500);
    expect(on({ validFrom: "2026-06-16" })).toBeUndefined();
    expect(on({ validTo: TODAY })).toBe(500);
    expect(on({ validTo: "2026-06-14" })).toBeUndefined();
  });

  it("takes the largest of overlapping rows, even from an older row or a step the need never reached", () => {
    const [b] = suggest([
      { moq: 600, rate: 90 },
      { moq: 350, rate: 85, validFrom: "2026-05-01" },
      { moq: 700, rate: 60, minQty: 1000 },
      { moq: 5000, validTo: "2026-06-14" },
      { moq: 6000, validFrom: "2026-06-16" },
    ]);
    // the newest row that applies to 700 still sets the rate
    expect(b).toMatchObject({ qty: 700, moq: 700, rate: 85 });
  });
});

describe("smallest order: units", () => {
  it("metres and kilograms keep a decimal smallest order; the need is still rounded up first", () => {
    expect(suggest([{ moq: 320.5 }], { ready: 180.4 })[0]).toMatchObject({ qty: 320.5 }); // need 319.6 -> 320
    expect(suggest([{ moq: 319.9 }], { ready: 180.4 })[0]).toMatchObject({ qty: 320 });
    const [kg] = suggest([{ moq: 412.75 }], { uom: "kg" });
    expect(kg.qty).toBe(412.75);
    expect(kg.why).toMatch(/smallest order of 412\.75 kg\.$/);
  });

  it("pieces: an untouched suggestion can be bought, also when the smallest order was typed as 500.5", () => {
    const suppliers = [{ id: "sup-a", name: "A", status: "active" }] as unknown as Supplier[];
    const problem = (moq: number) => {
      const [b] = suggest([{ moq }], { uom: "pcs" });
      return pickProblem({ materialId: "mat", materialCode: "MAT", locationId: LOC, uom: b.uom, suggestedQty: b.qty, qty: b.qty, defaultSupplierId: b.supplierId, supplierId: b.supplierId, why: b.why }, suppliers);
    };
    expect(problem(500)).toBeNull();
    expect(problem(500.5)).toBeNull();
  });
});

describe("smallest order: nothing to buy", () => {
  it("never turns a need of zero into an order", () => {
    expect(suggest([{ moq: 500 }], { ready: 200 })).toEqual([]); // at the minimum
    expect(suggest([{ moq: 500 }], { ready: 0, min: 0, max: 0 })).toEqual([]);
    expect(suggest([{ moq: 500 }], { ready: 0, levels: [], needs: [] })).toEqual([]);
  });

  it("stock on order that covers the need stops the raise; one short of the minimum brings it back", () => {
    expect(suggest([{ moq: 500 }], { pos: [onOrder(20)] })).toEqual([]);
    expect(suggest([{ moq: 500 }], { pos: [onOrder(19)] })[0]).toMatchObject({ qty: 500, inputs: { onOrder: 19, position: 199 } });
  });
});

it("a row saved before this story stays valid with none; zero, below zero and endless are refused", () => {
  const old = PriceListSchema.parse(row());
  expect("moq" in old).toBe(false);
  expect(supplierMoq([old], "sup-a", "mat", TODAY)).toBeUndefined();
  expect(PriceListSchema.safeParse(row({ moq: 0.001 })).success).toBe(true);
  for (const moq of [0, -1, NaN, Infinity]) expect(PriceListSchema.safeParse(row({ moq })).success).toBe(false);
});
