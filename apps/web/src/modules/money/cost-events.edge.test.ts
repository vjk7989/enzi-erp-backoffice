// E31.9 edges (story AC 1-4, rule R7, spec "E31.9"): one set of cost events for posting and stock value.
// Every figure is worked out by hand in minor units. Seed rates used: USD-SGD 1.33 (1 Nov), 1.34 (1 Dec); SGD-INR 62.2 (1 Dec), 62 (8 Dec);
// there is no CNY-SGD rate. The transfer markup is 10 %.
import type { Journal } from "@enzi/domain/finance/journal";
import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { Conversion } from "@enzi/domain/stock/conversion";
import type { Movement } from "@enzi/domain/stock/ledger";
import { customsOwnerChange } from "@enzi/domain/stock/receipt-stock";

import { costEvents, valuation, type ValuationInputs } from "./landed-costs/data";
import { loadPostingData, pendingPostings, postNewEvents, type PostingData } from "./posting";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const S = "sku-pace-tee-ember-s";
const M = "sku-pace-tee-ember-m";
const BONE = "sku-pace-tee-bone-m";
const TEE = "mat-gar-pace-tee";
type Size = { size: string; qty: number };
type Line = { materialId?: string; rate: number; sizes?: Size[]; qty?: number };

beforeEach(() => localStorage.clear());

/** Seed books, rates, periods, materials and styles with no business events, plus what the test adds. */
async function world(o: Partial<PostingData> = {}): Promise<PostingData> {
  const d = await loadPostingData();
  return {
    ...d, journals: [], pos: [], receipts: [], invoices: [], jobberBills: [], productionOrders: [], advances: [], creditEvents: [], notes: [], landedCosts: [], taxInvoices: [], sales: [],
    orders: [], creditNotes: [], creditEntries: [], pointEntries: [], returns: [], sessions: [], movements: [], conversions: [], ...o,
  };
}

/** A purchase order and its posted receipt. */
function delivery(id: string, companyId: string, currency: string, lines: Line[], receivedOn = "2026-11-30"): { po: PurchaseOrder; rc: Receipt } {
  const qtyOf = (l: Line) => l.qty ?? l.sizes!.reduce((s, x) => s + x.qty, 0);
  const po = {
    id: `po-${id}`, number: `PO-${id}`, companyId, currency,
    lines: lines.map((l, i) => ({ id: `${id}-l${i}`, materialId: l.materialId ?? TEE, qty: qtyOf(l), uom: "pcs", rate: l.rate, taxPct: 0, tolerancePct: 0 })),
  };
  const rc = {
    id: `rcp-${id}`, number: `GRN-${id}`, status: "posted", poId: po.id, locationId: "loc-bhiwandi", receivedOn,
    lines: lines.map((l, i) => ({ poLineId: `${id}-l${i}`, materialId: l.materialId ?? TEE, uom: "pcs", qty: qtyOf(l), qc: "passed", ...(l.sizes ? { sizes: l.sizes } : {}) })),
  };
  return { po: po as unknown as PurchaseOrder, rc: rc as unknown as Receipt };
}

/** A posted landed cost; the default moment is 5 Dec, 11:00 in India. */
const landed = (rc: Receipt, charges: LandedCost["charges"], at = "2026-12-05T05:30:00.000Z"): LandedCost => ({
  id: "lc-e1", number: "LC-E1", receiptId: rc.id, charges, lineWeights: Object.fromEntries(rc.lines.map((l) => [l.poLineId, 5])), status: "posted",
  history: [{ at, by: "Farah Khan", text: "Farah Khan posted the landed cost." }], createdAt: at, updatedAt: at,
});

let n = 0;
const mv = (o: Partial<Movement>): Movement => {
  const at = o.at ?? "2026-12-10T06:00:00.000Z";
  return { id: `mv-e319-${++n}`, at, skuId: S, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: 1, kind: "receipt", by: "Farah Khan", createdAt: at, updatedAt: at, ...o };
};
const sale = (refId: string, at: string, o: Partial<Movement> = {}) => mv({ kind: "sale", refType: "sales-order", refId, at, qty: -1, ...o });
const customs = (refId: string, at: string, qty: number, skuId = S) => [
  mv({ kind: "owner-change", refType: "customs", refId, at, skuId, ownerId: "co-sg", qty: -qty }),
  mv({ kind: "owner-change", refType: "customs", refId, at, skuId, ownerId: "co-in", qty }),
];
const journalOf = (d: { lines: Journal["lines"]; companyId: string; date: string; memo: string; source: Journal["source"] }): Journal => ({
  ...d, number: `JE-E-${++n}`, periodId: "p", by: "usr-farah", at: finance.at,
});

const inputs = (d: PostingData): ValuationInputs => ({ ...d, landedCosts: d.landedCosts ?? [] });
const built = (d: PostingData) => costEvents(inputs(d));
const transfersIn = (d: PostingData) => built(d).events.flatMap((e) => (e.kind === "transferIn" ? [[e.skuId, e.qty, e.valueMinor]] : []));
const landedOf = (d: PostingData, companyId: string) => built(d).events.flatMap((e) => (e.kind === "landed" && e.companyId === companyId ? [e.valueMinor] : []));
const linesOf = (d: PostingData, type: string, id: string, companyId = "co-in") =>
  pendingPostings(d).drafts.find((x) => x.source.type === type && x.source.id === id && x.companyId === companyId)?.lines.map((l) => [l.account, l.debit, l.credit]);
const cogsOf = (d: PostingData, refId: string) => linesOf(d, "cogs", refId)?.[0]?.[1];
const value = (d: PostingData, companyId: string, asOf = "2026-12-10") => {
  const v = valuation(inputs(d), companyId, asOf);
  if (!v.ok) throw new Error(v.error);
  return v.patch;
};

/** 10 pieces of size S bought by Singapore at USD 10: S$133.00 (1330 cents each). */
const singapore = () => delivery("SG", "co-sg", "USD", [{ rate: 10, sizes: [{ size: "S", qty: 10 }] }]);
/** USD 10 of freight paid by Singapore = S$13.40, so 13300 + 1340 = 14640, or 1464 a piece. */
const FREIGHT = { kind: "freight", amount: 1000, currency: "USD", payerCompanyId: "co-sg" } as const;
const DUTY = { kind: "duty", amount: 50_000, currency: "INR", payerCompanyId: "co-in" } as const;
/** 4 S and 6 M bought by India at Rs 1,000: 100000 paise each. */
const india = () => delivery("IN", "co-in", "INR", [{ rate: 1000, sizes: [{ size: "S", qty: 4 }, { size: "M", qty: 6 }] }]);

describe("AC2 landed cost by date", () => {
  it("a sale the day before leaves it out; the same India day and the day after carry it", async () => {
    const { po, rc } = india();
    // Posted 00:30 on 5 Dec in India, which is still 4 Dec in UTC. S takes 4/10 of 50000 = 20000, so 5000 a piece.
    const d = await world({
      pos: [po], receipts: [rc], landedCosts: [landed(rc, [DUTY], "2026-12-04T19:00:00.000Z")],
      movements: [sale("so-before", "2026-12-04T18:29:59.000Z"), sale("so-on", "2026-12-04T18:30:00.000Z"), sale("so-after", "2026-12-06T06:00:00.000Z")],
    });
    expect([cogsOf(d, "so-before"), cogsOf(d, "so-on"), cogsOf(d, "so-after")]).toEqual([100_000, 105_000, 105_000]);
  });

  it("a draft landed cost adds nothing to a sale and posts nothing", async () => {
    const { po, rc } = india();
    const d = await world({ pos: [po], receipts: [rc], landedCosts: [{ ...landed(rc, [DUTY]), status: "draft" }], movements: [sale("so-1", "2026-12-10T06:00:00.000Z")] });
    expect(cogsOf(d, "so-1")).toBe(100_000);
    expect(linesOf(d, "landed-cost", "lc-e1")).toBeUndefined();
  });
});

describe("AC2/AC3 who pays, and what is cost", () => {
  it("duty paid by India on a Singapore order goes into the India book only", async () => {
    const { po, rc } = singapore();
    const d = await world({ pos: [po], receipts: [rc], landedCosts: [landed(rc, [FREIGHT, DUTY])], movements: [mv({ ownerId: "co-sg", qty: 10, at: "2026-11-30T06:00:00.000Z" }), ...customs("cus-1", "2026-12-08T06:00:00.000Z", 4), sale("so-1", "2026-12-10T06:00:00.000Z")] });
    expect(landedOf(d, "co-sg")).toEqual([1340]);
    expect(landedOf(d, "co-in")).toEqual([50_000]);
    expect(value(d, "co-sg").costs[S]!.avgMinor).toBe(1464);
    // 4 x 1464 = 5856, +10 % = 6442, x 62 = 399404; (399404 + 50000) / 4 = 112351
    expect(cogsOf(d, "so-1")).toBe(112_351);
    expect(linesOf(d, "landed-cost", "lc-e1", "co-sg")).toEqual([["1320", 1340, 0], ["2150", 0, 1340]]);
    expect(linesOf(d, "landed-cost", "lc-e1", "co-in")).toEqual([["1300", 50_000, 0], ["2160", 0, 50_000]]);
  });

  it("recoverable import IGST is posted to 1410 and never reaches cost, with or without another charge", async () => {
    const { po, rc } = india();
    const igst = { kind: "import-igst", amount: 180_000, currency: "INR", payerCompanyId: "co-in" } as const;
    const base = { pos: [po], receipts: [rc], movements: [sale("so-1", "2026-12-10T06:00:00.000Z")] };
    const both = await world({ ...base, landedCosts: [landed(rc, [DUTY, igst])] });
    expect(landedOf(both, "co-in")).toEqual([20_000, 30_000]);
    expect(cogsOf(both, "so-1")).toBe(105_000);
    expect(linesOf(both, "landed-cost", "lc-e1")).toContainEqual(["1410", 180_000, 0]);
    const only = await world({ ...base, landedCosts: [landed(rc, [igst])] });
    expect(built(only).problems).toEqual([]);
    expect(landedOf(only, "co-in")).toEqual([]);
    expect(cogsOf(only, "so-1")).toBe(100_000);
  });
});

describe("customs transfers", () => {
  /** One transfer of 4 before the freight and one of 4 after it, the later one first in the ledger. */
  const two = async (o: Partial<PostingData> = {}) => {
    const { po, rc } = singapore();
    return world({
      pos: [po], receipts: [rc], landedCosts: [landed(rc, [FREIGHT])],
      movements: [...customs("cus-late", "2026-12-08T06:00:00.000Z", 4), ...customs("cus-early", "2026-12-03T06:00:00.000Z", 4), sale("so-1", "2026-12-10T06:00:00.000Z")], ...o,
    });
  };

  it("two transfers of one SKU are taken oldest first, each at the cost of its own day", async () => {
    const d = await two();
    expect(built(d).customs.map((c) => [c.tid, c.date])).toEqual([[`cus-early:${S}`, "2026-12-03"], [`cus-late:${S}`, "2026-12-08"]]);
    // early: 4 x 1330 = 5320, +10 % = 5852, x 62.2 = 363994; late: 5856, 6442, x 62 = 399404
    expect(transfersIn(d)).toEqual([[S, 4, 363_994], [S, 4, 399_404]]);
    expect(cogsOf(d, "so-1")).toBe(95_425); // 763398 / 8 = 95424.75
  });

  it("a posted transfer keeps its journal value and is not drafted again; the unposted one takes the freight", async () => {
    const posted = [["co-sg", "customs-transfer", "1250", "4100", 5000], ["co-in", "customs-transfer-in", "1300", "2500", 300_000]] as const;
    const journals = posted.map(([companyId, type, dr, cr, v]) =>
      journalOf({ companyId, date: "2026-12-03", memo: "Customs transfer cus-early", source: { type, id: "cus-early", key: `${type}:cus-early:${S}` }, lines: [{ account: dr, debit: v, credit: 0 }, { account: cr, debit: 0, credit: v }] }));
    const d = await two({ journals: journals as PostingData["journals"] });
    expect(transfersIn(d)).toEqual([[S, 4, 300_000], [S, 4, 399_404]]);
    expect(pendingPostings(d).drafts.filter((x) => x.source.type.startsWith("customs")).map((x) => x.source.id)).toEqual(["cus-late", "cus-late"]);
  });

  it("a transfer whose posting is refused is an exception, adds no cost, and does not stop the next one", async () => {
    const { po, rc } = singapore();
    // Singapore never bought size M, so it has no cost to sell at.
    const d = await world({ pos: [po], receipts: [rc], movements: [...customs("cus-bad", "2026-12-08T05:00:00.000Z", 2, M), ...customs("cus-ok", "2026-12-08T06:00:00.000Z", 4)] });
    // 5320, 5852, x 62 = 362824
    expect(transfersIn(d)).toEqual([[S, 4, 362_824]]);
    expect(pendingPostings(d).exceptions).toMatchObject([{ sourceType: "customs-transfer", sourceId: `cus-bad:${M}`, reason: `Customs transfer cus-bad: No cost for ${M} on 2026-12-08` }]);
    expect(value(d, "co-in").costs[M]!.standard).toBe(true);
  });

  // customsOwnerChange writes one pair per bin, and the same reference for every clearance of a SKU without a receipt,
  // so several pairs can share one journal key. 3 pieces: 4392, 4831, x 62 = 299522. 1 piece: 1464, 1610, x 62 = 99820.
  const clear = (qty: number, at: string, stock: Movement[]) =>
    customsOwnerChange({ skuId: S, locationId: "loc-bhiwandi", country: "India", state: "ready", qty, at, by: { id: "usr-founder", name: "Founder", role: "founder" }, stock }).map((m) => mv(m));
  const binned = (qty: number, binId?: string) => mv({ ownerId: "co-sg", qty, at: "2026-11-30T06:00:00.000Z", ...(binId ? { binId } : {}) });
  it.each([
    ["one clearance drawn from two bins", () => clear(4, "2026-12-08T06:00:00.000Z", [binned(3, "A"), binned(7, "B")])],
    ["two clearances of the SKU on different days", () => [...clear(3, "2026-12-08T06:00:00.000Z", [binned(10)]), ...clear(1, "2026-12-09T06:00:00.000Z", [binned(7)])]],
  ])("%s: posting the first pair does not change the India cost of the second", async (_name, rows) => {
    const { po, rc } = singapore();
    const d = await world({ pos: [po], receipts: [rc], landedCosts: [landed(rc, [FREIGHT])], movements: rows() });
    expect(transfersIn(d)).toEqual([[S, 3, 299_522], [S, 1, 99_820]]);
    const journals = pendingPostings(d).drafts.map(journalOf);
    expect(transfersIn({ ...d, journals: journals as PostingData["journals"] })).toEqual([[S, 3, 299_522], [S, 1, 99_820]]);
  });

  it("a conversion later on the customs day uses the cost that came through customs", async () => {
    const { po, rc } = singapore();
    const at = "2026-12-08T09:00:00.000Z";
    const conversion: Conversion = { id: "cnv-e1", number: "CNV-000001", locationId: "loc-bhiwandi", from: { skuId: S, qty: 2 }, outputs: [{ skuId: BONE, qty: 2 }], extraCost: 50, note: "", by: "Farah Khan", at, createdAt: at, updatedAt: at };
    const d = await world({ pos: [po], receipts: [rc], landedCosts: [landed(rc, [FREIGHT])], movements: customs("cus-1", "2026-12-08T06:00:00.000Z", 4), conversions: [conversion] });
    // half of 399404 = 199702, plus Rs 50
    expect(linesOf(d, "stock-conversion", "cnv-e1")).toEqual([["1300", 204_702, 0], ["1300", 0, 199_702], ["1330", 0, 5000]]);
    expect(transfersIn(d)).toEqual([[S, 4, 399_404], [BONE, 2, 204_702]]);
  });
});

describe("lines and rates that cannot be costed", () => {
  it("garment lines without sizes or without a linked style are skipped, the good line is costed, and a landed cost on them is named", async () => {
    const { po, rc } = delivery("GAP", "co-in", "INR", [{ rate: 1000, qty: 5 }, { materialId: "mat-loose", rate: 1000, sizes: [{ size: "S", qty: 5 }] }, { rate: 1000, sizes: [{ size: "S", qty: 4 }] }]);
    const d = await world({ pos: [po], receipts: [rc] });
    d.materials = [...d.materials, { id: "mat-loose", name: "Loose tee", kind: "garment" }];
    expect(built(d).events).toMatchObject([{ kind: "receipt", skuId: S, qty: 4, valueMinor: 400_000 }]);
    expect(built(d).problems).toEqual([]);
    const withLc = { ...d, landedCosts: [landed(rc, [DUTY])] };
    expect(built(withLc).problems).toEqual(["LC-E1: Every line needs at least one SKU."]);
    expect(landedOf(withLc, "co-in")).toEqual([]);
  });

  it("a missing exchange rate is named for the receipt and for the landed cost, which posts nothing", async () => {
    const cny = delivery("CNY", "co-sg", "CNY", [{ rate: 10, sizes: [{ size: "M", qty: 3 }] }]);
    const { po, rc } = singapore();
    const d = await world({ pos: [cny.po, po], receipts: [cny.rc, rc], landedCosts: [landed(rc, [{ ...FREIGHT, currency: "CNY" }])] });
    expect(built(d).problems).toEqual(["GRN-CNY: add the CNY→SGD rate for 2026-11-30.", "LC-E1: add the CNY→SGD rate for 2026-12-05."]);
    expect(built(d).events).toMatchObject([{ kind: "receipt", skuId: S, valueMinor: 13_300 }]);
    expect(linesOf(d, "landed-cost", "lc-e1", "co-sg")).toBeUndefined();
    expect(pendingPostings(d).exceptions.map((e) => e.sourceId).sort()).toEqual(["lc-e1", "rcp-CNY"]);
  });
});

describe("AC1/AC4 posting and stock value agree", () => {
  it("one piece written off costs the average that stock value shows, in both books", async () => {
    const { po, rc } = singapore();
    const off = (ownerId: string) => mv({ kind: "adjustment", refType: "adjustment", refId: `adj-${ownerId}`, qty: -1, ownerId });
    const d = await world({
      pos: [po], receipts: [rc], landedCosts: [landed(rc, [FREIGHT])],
      movements: [mv({ ownerId: "co-sg", qty: 10, at: "2026-11-30T06:00:00.000Z" }), ...customs("cus-1", "2026-12-08T06:00:00.000Z", 4), off("co-sg"), off("co-in")],
    });
    for (const [companyId, avg] of [["co-sg", 1464], ["co-in", 99_851]] as const) {
      expect(value(d, companyId).costs[S]!.avgMinor).toBe(avg);
      expect(linesOf(d, "stock-adjustment", `adj-${companyId}`, companyId)).toEqual([["5300", avg, 0], ["1300", 0, avg]]);
    }
  });

  it("without landed or customs data the figures are the plain receipt average", async () => {
    const a = delivery("A", "co-in", "INR", [{ rate: 1000, sizes: [{ size: "S", qty: 4 }] }]);
    const b = delivery("B", "co-in", "INR", [{ rate: 1333.33, sizes: [{ size: "S", qty: 1 }] }], "2026-12-02");
    // Newest receipt first: the order of the list must not matter. 400000 less the 100000 sold = 300000 for 3, + 133333 = 433333 for 4.
    const d = await world({ pos: [a.po, b.po], receipts: [b.rc, a.rc], landedCosts: undefined, movements: [mv({ qty: 5, at: "2026-12-02T06:00:00.000Z" }), sale("so-1", "2026-12-01T06:00:00.000Z"), sale("so-2", "2026-12-10T06:00:00.000Z", { qty: -2 })] });
    expect(built(d)).toMatchObject({ problems: [], customs: [] });
    expect(cogsOf(d, "so-1")).toBe(100_000);
    expect(cogsOf(d, "so-2")).toBe(216_667); // half of 433333, the odd paisa goes with the sale
    // 433333 - 216667 = 216666 stays for 2
    expect(value(d, "co-in").rows).toEqual([{ skuId: S, qty: 2, avgMinor: 108_333, valueMinor: 216_666, standard: false }]);
  });
});

it("AC3 on the seed: Post new events posts LC-000001 once per payer with the right amounts, and nothing the second time", async () => {
  const before = transfersIn(await loadPostingData());
  // 1000 m x USD 3.80 x 1.33 = 505400, + freight 56280 = 561680; 400 m = 224672, +10 % = 247139, x 62 = 15322618
  expect(before).toContainEqual(["mat-twl-sage", 400, 15_322_618]);
  expect((await postNewEvents(finance)).posted).toBeGreaterThan(0);
  expect((await postNewEvents(finance)).posted).toBe(0);
  const data = await loadPostingData();
  const lc = data.journals.flatMap((j) => (j.source !== "manual" && j.source.type === "landed-cost" ? [[j.source.key, j.lines.map((l) => [l.account, l.debit, l.credit])]] : []));
  expect(lc.sort()).toEqual([
    ["landed-cost:lc-000001:co-in", [["1300", 2_150_000, 0], ["2160", 0, 2_150_000]]],
    ["landed-cost:lc-000001:co-sg", [["1320", 56_280, 0], ["2150", 0, 56_280]]],
  ]);
  expect(transfersIn(data)).toEqual(before);
});
