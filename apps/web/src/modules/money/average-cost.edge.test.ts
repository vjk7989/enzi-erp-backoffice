// E31.12 edges (ADR-244, spec "E31.12"): the books and the stock value over real chains of ledger rows. Figures by hand, in minor units.
// Seed rates used: USD-SGD 1.34 and SGD-INR 62.2 (1 Dec), SGD-INR 62 (8 Dec). The transfer markup is 10 %. Tests run in India time.
import { isQuantityEvent, standardVsActual } from "@enzi/domain/finance/valuation";
import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Conversion } from "@enzi/domain/stock/conversion";
import type { Movement } from "@enzi/domain/stock/ledger";

import { costEvents, purchaseAverages, valuation, type ValuationInputs } from "./landed-costs/data";
import { loadPostingData, pendingPostings, type PostingData } from "./posting";

const S = "sku-pace-tee-ember-s";
const BONE = "sku-pace-tee-bone-m";
const TEE = "mat-gar-pace-tee";
const BONE_TEE = "mat-gar-bone";

beforeEach(() => localStorage.clear());

/** Seed books, rates, periods, materials and styles with no business events, plus what the test adds. */
async function world(o: Partial<PostingData>): Promise<PostingData> {
  const d = await loadPostingData();
  return {
    ...d, journals: [], pos: [], receipts: [], invoices: [], jobberBills: [], productionOrders: [], advances: [], creditEvents: [], notes: [], landedCosts: [], taxInvoices: [], sales: [],
    orders: [], creditNotes: [], creditEntries: [], pointEntries: [], returns: [], sessions: [], movements: [], conversions: [], ...o,
    materials: [...d.materials, { id: BONE_TEE, name: "Bone tee", kind: "garment", styleCode: "pace-tee", colourCode: "bone" }],
  };
}

const noon = (day: number) => `2026-12-${String(day).padStart(2, "0")}T06:30:00.000Z`;
let n = 0;
const mv = (kind: Movement["kind"], qty: number, at: string, o: Partial<Movement> = {}): Movement => {
  const id = `mv-e3112-${++n}`;
  return { id, at, skuId: S, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind, refType: "test", refId: id, by: "Farah Khan", createdAt: at, updatedAt: at, ...o };
};
const sale = (refId: string, qty: number, at: string, o: Partial<Movement> = {}) => mv("sale", -qty, at, { refType: "sales-order", refId, ...o });
const customs = (refId: string, qty: number, at: string) => [
  mv("owner-change", -qty, at, { refType: "customs", refId, ownerId: "co-sg" }),
  mv("owner-change", qty, at, { refType: "customs", refId }),
];

/** Tees of one size bought on one order and received on `day` of December, with the ledger row. */
function buy(id: string, day: number, qty: number, rate: number, o: { companyId?: string; currency?: string; bone?: boolean } = {}) {
  const { companyId = "co-in", currency = "INR", bone = false } = o;
  const materialId = bone ? BONE_TEE : TEE;
  const po = { id: `po-${id}`, number: `PO-${id}`, companyId, currency, lines: [{ id: `${id}-l0`, materialId, qty, uom: "pcs", rate, taxPct: 0, tolerancePct: 0 }] };
  const rc = {
    id: `rcp-${id}`, number: `GRN-${id}`, status: "posted", poId: po.id, locationId: "loc-bhiwandi", receivedOn: noon(day).slice(0, 10),
    lines: [{ poLineId: `${id}-l0`, materialId, uom: "pcs", qty, qc: "passed", sizes: [{ size: bone ? "M" : "S", qty }] }],
  };
  return { po: po as unknown as PurchaseOrder, rc: rc as unknown as Receipt, row: mv("receipt", qty, noon(day), { skuId: bone ? BONE : S, ownerId: companyId, refType: "receipt", refId: rc.id }) };
}
const bought = (...b: ReturnType<typeof buy>[]) => ({ pos: b.map((x) => x.po), receipts: b.map((x) => x.rc) });
/** Rs 1,000 of freight paid by India, posted on `day`. */
const freight = (rc: Receipt, day: number): LandedCost => ({
  id: "lc-1", number: "LC-1", receiptId: rc.id, charges: [{ kind: "freight", amount: 100_000, currency: "INR", payerCompanyId: "co-in" }], lineWeights: { [rc.lines[0]!.poLineId]: 5 }, status: "posted",
  history: [{ at: noon(day), by: "Farah Khan", text: "Farah Khan posted the landed cost." }], createdAt: noon(day), updatedAt: noon(day),
});
const converted = (qty: number, day: number, extraCost: number) => {
  const at = noon(day);
  const c: Conversion = { id: "cnv-1", number: "CNV-000001", locationId: "loc-bhiwandi", from: { skuId: S, qty }, outputs: [{ skuId: BONE, qty }], extraCost, note: "", by: "Farah Khan", at, createdAt: at, updatedAt: at };
  const ref = { refType: "conversion", refId: c.id };
  return { c, rows: [mv("conversion", -qty, at, ref), mv("conversion", qty, at, { ...ref, skuId: BONE })] };
};

const inputs = (d: PostingData): ValuationInputs => ({ ...d, landedCosts: d.landedCosts ?? [] });
const value = (d: PostingData, companyId = "co-in", asOf = "2026-12-20") => {
  const v = valuation(inputs(d), companyId, asOf);
  if (!v.ok) throw new Error(v.error);
  return v.patch;
};
/** Everything posted: no exception, nothing left out as opening history. */
const allDrafts = (d: PostingData) => {
  const p = pendingPostings(d);
  expect(p.exceptions).toEqual([]);
  expect(Object.values(p.earlier ?? {})).toEqual([]);
  return p.drafts;
};
/** Debits less credits of the garment inventory account up to a day. */
const inventory = (d: PostingData, companyId = "co-in", asOf = "2026-12-20") =>
  allDrafts(d).filter((x) => x.companyId === companyId && x.date <= asOf).flatMap((x) => x.lines).filter((l) => l.account === (companyId === "co-in" ? "1300" : "1320")).reduce((s, l) => s + l.debit - l.credit, 0);
const linesOf = (d: PostingData, id: string) => pendingPostings(d).drafts.find((x) => x.source.id === id)?.lines.map((l) => [l.account, l.debit, l.credit]);
const cogsOf = (d: PostingData, id: string) => linesOf(d, id)?.[0]?.[1];
const customsIn = (d: PostingData) => costEvents(inputs(d)).events.flatMap((e) => (e.kind === "transferIn" ? [e.valueMinor] : []));

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
};

describe("the books against the stock value", () => {
  it("agree after every step of a chain and end at zero with no stock left", async () => {
    const a = buy("A", 1, 10, 1000);
    const b = buy("B", 3, 7, 1300);
    const d = await world({
      ...bought(a, b), landedCosts: [freight(a.rc, 6)],
      movements: [
        a.row, sale("so-1", 5, noon(2)), b.row,
        mv("sale-return", 2, noon(4), { refType: "customer-return", refId: "crt-1", state: "awaiting-inspection" }),
        mv("count-correction", -1, noon(5), { refType: "count", refId: "cnt-1" }),
        sale("so-2", 6, noon(7)), sale("so-3", 7, noon(7)),
      ],
    });
    // [day, pieces, value]. Day 4: 2 at 117500. Day 6: 13 of the 17 bought are held, so 100000 x 13/17 = 76471 of the freight.
    const steps = [[1, 10, 1_000_000], [2, 5, 500_000], [3, 12, 1_410_000], [4, 14, 1_645_000], [5, 13, 1_527_500], [6, 13, 1_603_971], [7, 0, 0]] as const;
    let movements = 0;
    for (const [day, qty, worth] of steps) {
      const asOf = noon(day).slice(0, 10);
      const v = value(d, "co-in", asOf);
      movements += 1;
      expect([day, v.costs[S]!.qty, v.costs[S]!.valueMinor]).toEqual([day, qty, worth]);
      expect(Math.abs(inventory(d, "co-in", asOf) - worth)).toBeLessThanOrEqual(movements);
      // the screen shows pieces x the rounded average, so half a paisa a piece more
      expect(Math.abs(v.totalMinor - worth)).toBeLessThanOrEqual(qty / 2);
    }
    expect(linesOf(d, "lc-1")).toEqual([["1300", 76_471, 0], ["5000", 23_529, 0], ["2150", 0, 100_000]]);
    expect(inventory(d)).toBe(0);
    expect(value(d)).toMatchObject({ rows: [], totalMinor: 0 });
  });

  it("late freight on stock that began with uncosted pieces splits the same way in both", async () => {
    // 5 opening + 10 bought, 8 sold: the 5 leave first, then 3 of the 10. 7 + 10 more = 17 held of 20 bought.
    const a = buy("A", 2, 10, 1000);
    const b = buy("B", 4, 10, 1300);
    const d = await world({ ...bought(a, b), landedCosts: [freight(a.rc, 5)], movements: [mv("opening", 5, noon(1)), a.row, sale("so-1", 8, noon(3)), b.row] });
    expect(linesOf(d, "lc-1")).toEqual([["1300", 85_000, 0], ["5000", 15_000, 0], ["2150", 0, 100_000]]);
    // 700000 + 1300000 + 85000
    expect(value(d).costs[S]).toMatchObject({ qty: 17, valueMinor: 2_085_000 });
  });

  it("agree when pieces converted in arrive on the day of a late freight", async () => {
    // 10 bone bought and sold, then 10 ember converted to bone on the freight day. 10 of the 20 costed in are held.
    // Rule 1: arrivals with a cost come before late landed cost, so half of 100000 joins the stock, as in the books.
    const bone = buy("BONE", 1, 10, 1000, { bone: true });
    const ember = buy("EMBER", 1, 10, 1000);
    const { c, rows } = converted(10, 5, 0);
    const d = await world({ ...bought(bone, ember), landedCosts: [freight(bone.rc, 5)], conversions: [c], movements: [bone.row, ember.row, sale("so-1", 10, noon(2), { skuId: BONE }), ...rows] });
    expect(linesOf(d, "lc-1")).toEqual([["1300", 50_000, 0], ["5000", 50_000, 0], ["2150", 0, 100_000]]);
    expect(inventory(d)).toBe(1_050_000);
    expect(value(d).costs[BONE]).toMatchObject({ qty: 10, valueMinor: 1_050_000 });
  });
});

describe("customs and conversions after stock left", () => {
  /** Singapore: 10 at USD 10 (13400 cents), 4 cleared, 6 more at USD 12 (9648 cents), 4 cleared. */
  const cleared = async () => {
    const usd = { companyId: "co-sg", currency: "USD" };
    const a = buy("A", 1, 10, 10, usd);
    const b = buy("B", 4, 6, 12, usd);
    return world({ ...bought(a, b), movements: [a.row, ...customs("cus-1", 4, noon(3)), b.row, ...customs("cus-2", 4, noon(8))] });
  };

  it("the second clearance costs the average of what Singapore still held", async () => {
    const d = await cleared();
    // 1: 5360, +10 % = 5896, x 62.2 = 366731. 2: (8040 + 9648) / 12 x 4 = 5896, 6485.6 = 6486, x 62 = 402132
    expect(customsIn(d)).toEqual([366_731, 402_132]);
    expect(value(d, "co-sg").costs[S]).toMatchObject({ qty: 8, valueMinor: 11_792, avgMinor: 1474 });
    expect(inventory(d, "co-sg")).toBe(11_792);
    expect(inventory(d)).toBe(768_863);
    expect(value(d).costs[S]).toMatchObject({ qty: 8, valueMinor: 768_863 });
  });

  it("a conversion after a sale takes the average of what is held, and the rest keeps it", async () => {
    const a = buy("A", 1, 10, 1000);
    const b = buy("B", 3, 10, 1300);
    const { c, rows } = converted(3, 4, 50);
    const d = await world({ ...bought(a, b), conversions: [c], movements: [a.row, sale("so-1", 5, noon(2)), b.row, ...rows] });
    // 1800000 for 15, so 3 take 360000; Rs 50 extra
    expect(linesOf(d, "cnv-1")).toEqual([["1300", 365_000, 0], ["1300", 0, 360_000], ["1330", 0, 5000]]);
    expect(value(d).costs).toMatchObject({ [S]: { qty: 12, valueMinor: 1_440_000 }, [BONE]: { qty: 3, valueMinor: 365_000 } });
    expect(inventory(d)).toBe(1_805_000);
  });

  it("AC4: the purchase averages still cost a clearance as before this work", async () => {
    // Without what left: (13400 + 9648) / 16 x 4 = 5762, 6338.2 = 6338, x 62 = 392956; with 366731 for 8 = 94960.875
    expect(purchaseAverages(inputs(await cleared()), "co-in", "2026-12-20")[S]).toEqual({ qty: 8, valueMinor: 759_687, avgMinor: 94_961, standard: false });
  });
});

it("a sale one second before midnight costs the old average, one at midnight the purchase of the new day", async () => {
  const a = buy("A", 1, 10, 1000);
  const b = buy("B", 5, 10, 1300);
  // 4 Dec 18:30 UTC is 5 Dec 00:00 in India: (500000 + 1300000) / 15 x 5
  const d = await world({ ...bought(a, b), movements: [a.row, sale("so-late", 5, "2026-12-04T18:29:59.000Z"), sale("so-early", 5, "2026-12-04T18:30:00.000Z"), b.row] });
  expect([cogsOf(d, "so-late"), cogsOf(d, "so-early")]).toEqual([500_000, 600_000]);
  expect(value(d, "co-in", "2026-12-04").costs[S]).toMatchObject({ qty: 5, valueMinor: 500_000 });
});

it("AC4: a sold-out style stays in Standard vs actual with its purchase cost", async () => {
  const a = buy("A", 1, 10, 1000);
  const d = await world({ ...bought(a), movements: [a.row, sale("so-1", 10, noon(2))] });
  expect(value(d).costs[S]).toMatchObject({ qty: 0, valueMinor: 0 });
  const row = standardVsActual(d.styles, purchaseAverages(inputs(d), "co-in", "2026-12-20")).find((r) => r.styleCode.toLowerCase() === "pace-tee");
  expect(row).toMatchObject({ actualMinor: 100_000 });
});

it("reads frozen records and gives the same events twice; none is a quantity event when none is passed", async () => {
  const a = buy("A", 1, 10, 1000);
  const { c, rows } = converted(3, 4, 0);
  const d = deepFreeze(inputs(await world({ ...bought(a), landedCosts: [freight(a.rc, 3)], conversions: [c], movements: [a.row, sale("so-1", 5, noon(2)), ...rows] })));
  expect(costEvents(d)).toEqual(costEvents(d));
  expect(costEvents(d, []).events.some(isQuantityEvent)).toBe(false);
  expect(costEvents(d, []).events.map((e) => e.kind)).toEqual(["receipt", "landed", "transferIn"]);
});
