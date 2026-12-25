// E31.10 edges (story AC 1-3, rule R8, spec "E31.10"): which pieces count as gone when a late landed cost is posted.
// Figures are worked out by hand in minor units. Seed rates on 5 Dec: USD-INR 83.4, USD-SGD 1.34, SGD-INR 62.2. Tests run in India time.
import type { Journal } from "@enzi/domain/finance/journal";
import { validateJournal } from "@enzi/domain/finance/journal";
import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { ReturnNote } from "@enzi/domain/procurement/return-note";
import type { Movement } from "@enzi/domain/stock/ledger";

import { goneCosts, valuation, type ValuationInputs } from "./landed-costs/data";
import { loadPostingData, pendingPostings, type PostingData } from "./posting";

const S = "sku-pace-tee-ember-s";
const M = "sku-pace-tee-ember-m";
const TEE = "mat-gar-pace-tee";
const DAY = "2026-12-05";
type Line = { rate: number; size: string; qty: number };

beforeEach(() => localStorage.clear());

/** Seed books, rates, periods, materials and styles with no business events, plus what the test adds. */
async function world(o: Partial<PostingData>): Promise<PostingData> {
  const d = await loadPostingData();
  return {
    ...d, journals: [], pos: [], receipts: [], invoices: [], jobberBills: [], productionOrders: [], advances: [], creditEvents: [], notes: [], landedCosts: [], taxInvoices: [], sales: [],
    orders: [], creditNotes: [], creditEntries: [], pointEntries: [], returns: [], sessions: [], movements: [], conversions: [], ...o,
  };
}

let n = 0;
const at = (day: string) => (day.includes("T") ? day : `${day}T06:00:00.000Z`);
const mv = (day: string, kind: Movement["kind"], qty: number, o: Partial<Movement> = {}): Movement => ({
  id: `mv-e3110-${++n}`, at: at(day), skuId: S, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind, by: "Farah Khan", createdAt: at(day), updatedAt: at(day), ...o,
});
const sale = (day: string, qty: number, o: Partial<Movement> = {}) => mv(day, "sale", -qty, { refType: "sales-order", refId: `so-${day}`, ...o });
const back = (day: string, qty: number) => mv(day, "sale-return", qty, { refType: "customer-return", refId: `ret-${day}` });
const writeOff = (day: string, qty: number, o: Partial<Movement> = {}) => mv(day, "adjustment", -qty, { refType: "adjustment", refId: `adj-${day}`, ...o });
const customs = (day: string, qty: number) => [
  mv(day, "owner-change", -qty, { refType: "customs", refId: `cus-${day}`, ownerId: "co-sg" }),
  mv(day, "owner-change", qty, { refType: "customs", refId: `cus-${day}` }),
];

/** A purchase order, its posted receipt and the stock that receipt brought in. */
function delivery(id: string, companyId: string, currency: string, lines: Line[], on = "2026-11-30") {
  const po = { id: `po-${id}`, number: `PO-${id}`, companyId, currency, supplierId: "sup-1", lines: lines.map((l, i) => ({ id: `${id}-l${i}`, materialId: TEE, qty: l.qty, uom: "pcs", rate: l.rate, taxPct: 0, tolerancePct: 0 })) } as unknown as PurchaseOrder;
  const rc = {
    id: `rcp-${id}`, number: `GRN-${id}`, status: "posted", poId: po.id, locationId: "loc-bhiwandi", receivedOn: on,
    lines: lines.map((l, i) => ({ poLineId: `${id}-l${i}`, materialId: TEE, uom: "pcs", qty: l.qty, qc: "passed", sizes: [{ size: l.size, qty: l.qty }] })),
  } as unknown as Receipt;
  return { po, rc, stock: lines.map((l) => mv(on, "receipt", l.qty, { ownerId: companyId, skuId: `sku-pace-tee-ember-${l.size.toLowerCase()}`, refType: "receipt", refId: rc.id })) };
}
const landedCost = (rc: Receipt, charges: LandedCost["charges"], posted = "2026-12-05T05:30:00.000Z"): LandedCost => ({
  id: "lc-e1", number: "LC-E1", receiptId: rc.id, charges, lineWeights: Object.fromEntries(rc.lines.map((l) => [l.poLineId, 5])), status: "posted",
  history: [{ at: posted, by: "Farah Khan", text: "Farah Khan posted the landed cost." }], createdAt: posted, updatedAt: posted,
});

const FREIGHT = { kind: "freight", amount: 100_000, currency: "INR", payerCompanyId: "co-in" } as const;
const SG_FREIGHT = { kind: "freight", amount: 1000, currency: "USD", payerCompanyId: "co-sg" } as const; // S$13.40
const DUTY = { kind: "duty", amount: 50_000, currency: "INR", payerCompanyId: "co-in" } as const;

/** India bought 100 S at Rs 100 on 30 Nov; the charges are posted on 5 Dec. */
async function india(movements: Movement[], charges: LandedCost["charges"] = [FREIGHT], posted?: string, more: Partial<PostingData> = {}) {
  const { po, rc, stock } = delivery("IN", "co-in", "INR", [{ rate: 100, size: "S", qty: 100 }]);
  return world({ pos: [po], receipts: [rc], landedCosts: [landedCost(rc, charges, posted)], movements: [...stock, ...movements], ...more });
}
/** Singapore bought `qty` S at USD 10 on 30 Nov. */
async function singapore(movements: Movement[], charges: LandedCost["charges"], qty = 10) {
  const { po, rc, stock } = delivery("SG", "co-sg", "USD", [{ rate: 10, size: "S", qty }]);
  return world({ pos: [po], receipts: [rc], landedCosts: [landedCost(rc, charges)], movements: [...stock, ...movements] });
}

const landedDrafts = (d: PostingData) => pendingPostings(d).drafts.filter((x) => x.source.type === "landed-cost");
const linesOf = (d: PostingData, companyId = "co-in") => landedDrafts(d).find((x) => x.companyId === companyId)?.lines.map((l) => [l.account, l.debit, l.credit]);
const asJournals = (d: PostingData, keep: (type: string) => boolean): Journal[] =>
  pendingPostings(d).drafts.filter((x) => keep(x.source.type)).map((x) => ({ ...x, number: `JE-${++n}`, periodId: "p", by: "usr-farah", at: "2026-12-14T10:00:00.000Z" }) as unknown as Journal);
/** Freight of Rs 1,000 with this many paise still in stock; the rest is cost of sales. */
const freightKept = (kept: number) => [["1300", kept, 0], ["5000", 100_000 - kept, 0], ["2150", 0, 100_000]].filter(([, dr, cr]) => dr !== 0 || cr !== 0);

describe("which pieces are gone", () => {
  it.each<[string, () => Movement[], number]>([
    ["none sold", () => [], 100_000],
    ["all sold", () => [sale("2026-12-01", 100)], 0],
    ["40 sold, then 10 returned", () => [sale("2026-12-01", 40), back("2026-12-03", 10)], 70_000],
    ["all sold, then all returned", () => [sale("2026-12-01", 100), back("2026-12-04", 100)], 100_000],
    // 50 opening pieces were never costed: 150 - 30 = 120 is still at least the 100 costed, but 150 - 60 = 90 is not
    ["more held than was costed, 30 sold", () => [mv("2026-11-01", "opening", 50), sale("2026-12-01", 30)], 100_000],
    ["more held than was costed, 60 sold", () => [mv("2026-11-01", "opening", 50), sale("2026-12-01", 60)], 90_000],
    ["pieces moved to another state are still held", () => [mv("2026-12-01", "state-change", -30), mv("2026-12-01", "state-change", 30, { state: "rejected" })], 100_000],
  ])("%s", async (_name, rows, kept) => {
    expect(linesOf(await india(rows()))).toEqual(freightKept(kept));
  });

  it("two receipts of one SKU are one pool, but a receipt after the posting date does not count", async () => {
    const second = async (on: string) => {
      const d = await india([sale("2026-12-01", 30)]);
      const b = delivery("B", "co-in", "INR", [{ rate: 100, size: "S", qty: 100 }], on);
      return { ...d, pos: [...d.pos, b.po], receipts: [...d.receipts, b.rc], movements: [...d.movements, ...b.stock] };
    };
    expect(linesOf(await second("2026-12-02"))).toEqual(freightKept(85_000)); // 170 of 200
    expect(linesOf(await second(DAY))).toEqual(freightKept(85_000)); // an arrival counts on its own day
    expect(linesOf(await second("2026-12-06"))).toEqual(freightKept(70_000)); // 70 of 100
  });

  it("each size loses its own share", async () => {
    // by value 4 x 1000 : 6 x 500 = 4 : 3, so S takes 40000 and M 30000; gone: 1/4 of S = 10000, 3/6 of M = 15000
    const { po, rc, stock } = delivery("2S", "co-in", "INR", [{ rate: 1000, size: "S", qty: 4 }, { rate: 500, size: "M", qty: 6 }]);
    const d = await world({ pos: [po], receipts: [rc], landedCosts: [landedCost(rc, [{ ...DUTY, amount: 70_000 }])], movements: [...stock, sale("2026-12-01", 1), sale("2026-12-02", 3, { skuId: M })] });
    expect(linesOf(d)).toEqual([["1300", 45_000, 0], ["5000", 25_000, 0], ["2160", 0, 70_000]]);
  });
});

describe("customs, payers and currencies", () => {
  it("Singapore freight and India duty are each split by what that book still holds", async () => {
    // Singapore: 4 of 10 cleared, so 536 of 1340 goes to 5010. India: 4 came in and 1 was sold, so 1/4 of 50000.
    const d = await singapore([...customs("2026-12-03", 4), sale("2026-12-04", 1)], [SG_FREIGHT, DUTY]);
    expect(linesOf(d, "co-sg")).toEqual([["1320", 804, 0], ["5010", 536, 0], ["2150", 0, 1340]]);
    expect(linesOf(d, "co-in")).toEqual([["1300", 37_500, 0], ["5000", 12_500, 0], ["2160", 0, 50_000]]);
  });

  it("one book with part cleared through customs and part written off uses both expense accounts", async () => {
    const d = await singapore([...customs("2026-12-03", 4), writeOff("2026-12-04", 2, { ownerId: "co-sg" })], [SG_FREIGHT]);
    expect(linesOf(d, "co-sg")).toEqual([["1320", 536, 0], ["5010", 536, 0], ["5000", 268, 0], ["2150", 0, 1340]]);
  });

  it("a foreign charge is split after conversion and keeps its currency on the payable", async () => {
    // USD 12.34 x 83.4 = 102915.6, so 102916; 30 % is 30874.8, so 30875
    const d = await india([sale("2026-12-01", 30)], [{ ...FREIGHT, amount: 1234, currency: "USD" }]);
    expect(linesOf(d)).toEqual([["1300", 72_041, 0], ["5000", 30_875, 0], ["2150", 0, 102_916]]);
    expect(landedDrafts(d)[0]!.lines.map((l) => l.fx)).toEqual([undefined, undefined, { currency: "USD", amount: 1234 }]);
  });

  it("awkward amounts: the parts of every charge add up to its payable and both journals balance", async () => {
    const charges: LandedCost["charges"] = [
      { ...SG_FREIGHT, amount: 1001 }, { ...SG_FREIGHT, kind: "insurance", amount: 1, currency: "SGD" }, { ...SG_FREIGHT, kind: "other", amount: 100, currency: "SGD" },
      { ...DUTY, amount: 10_001 }, { ...DUTY, kind: "other", amount: 2 },
    ];
    const d = await singapore([...customs("2026-12-03", 3), writeOff("2026-12-04", 2, { ownerId: "co-sg" }), sale("2026-12-04", 1)], charges, 7);
    const got = landedDrafts(d);
    expect(got.map((x) => x.companyId)).toEqual(["co-sg", "co-in"]);
    const paid: number[] = [];
    for (const x of got) {
      expect(validateJournal(x, d.books.find((b) => b.companyId === x.companyId)!)).toBeUndefined();
      for (const c of x.lines.filter((l) => l.credit > 0)) {
        expect(x.lines.filter((l) => l.memo === c.memo).reduce((s, l) => s + l.debit, 0)).toBe(c.credit);
        paid.push(c.credit);
      }
    }
    expect(paid).toEqual([1341, 1, 100, 10_001, 2]); // 1001 x 1.34 = 1341.34
  });

  it("import IGST is split only when it is confirmed as not recoverable, beside a freight charge", async () => {
    const igst = { kind: "import-igst", amount: 180_000, currency: "INR", payerCompanyId: "co-in" } as const;
    const d = await india([sale("2026-12-01", 30)], [FREIGHT, igst]);
    const freight = [["1300", 70_000, 0], ["5000", 30_000, 0], ["2150", 0, 100_000]];
    expect(linesOf(d)).toEqual([...freight, ["1410", 180_000, 0], ["2160", 0, 180_000]]);
    const books = d.books.map((b) => ({ ...b, settings: b.settings.map((s) => (s.key === "importIgstRecoverable" ? { ...s, value: false, status: "confirmed" as const } : s)) }));
    expect(linesOf({ ...d, books })).toEqual([...freight, ["1300", 126_000, 0], ["5000", 54_000, 0], ["2160", 0, 180_000]]);
  });
});

describe("the posting day", () => {
  const note = {
    id: "grt-1", number: "GRT-000001", type: "goods-return", supplierId: "sup-1", poId: "po-IN", reason: "Faulty", currency: "INR", fxRate: 1, status: "sent", raisedOn: DAY,
    lines: [{ poLineId: "IN-l0", materialId: TEE, description: "Tee", qty: 30, uom: "pcs", rate: 100, taxPct: 0 }], sent: { on: DAY, locationId: "loc-bhiwandi" }, history: [], createdAt: at(DAY), updatedAt: at(DAY),
  } as unknown as ReturnNote;
  it.each<[string, string, () => Promise<PostingData>]>([
    ["a sale", "cogs", () => india([sale(DAY, 30)])],
    ["a write-off", "stock-adjustment", () => india([writeOff(DAY, 30)])],
    ["a count correction", "stock-count", () => india([mv(DAY, "count-correction", -30, { refType: "count", refId: "cnt-1" })])],
    ["a supplier return", "debit-note", () => india([mv(DAY, "supplier-return", -30, { refType: "return-note", refId: "grt-1" })], [FREIGHT], undefined, { notes: [note] })],
  ])("%s of that day counts as gone only when it is in the books", async (_name, type, make) => {
    const d = await make();
    expect(linesOf(d)).toEqual(freightKept(100_000));
    // the journal is the one posting itself writes, so its key is the real one
    const journals = asJournals(d, (t) => t === type);
    expect(journals.map((j) => j.companyId)).toContain("co-in");
    expect(linesOf({ ...d, journals })).toEqual(freightKept(70_000));
  });

  it("a customs clearance of that day counts as gone only when it is in the books; each clearance has its own key", async () => {
    const [a, b] = [customs(DAY, 4), customs(DAY, 2)]; // one reference and SKU, so the second is SKU#2
    const d = await singapore([...a, ...b], [SG_FREIGHT]);
    expect(linesOf(d, "co-sg")).toEqual([["1320", 1340, 0], ["2150", 0, 1340]]);
    const both = asJournals(d, (t) => t.startsWith("customs-transfer"));
    expect(both).toHaveLength(4);
    expect(linesOf({ ...d, journals: both }, "co-sg")).toEqual([["1320", 536, 0], ["5010", 804, 0], ["2150", 0, 1340]]);
    const first = both.filter((j) => j.source !== "manual" && j.source.key.endsWith(S));
    expect(first).toHaveLength(2);
    expect(linesOf({ ...d, journals: first }, "co-sg")).toEqual([["1320", 804, 0], ["5010", 536, 0], ["2150", 0, 1340]]);
  });

  it("days are India days: 23:59:59 the night before is gone, midnight is the same day, and the next day never counts", async () => {
    // posted at 00:30 on 5 Dec in India, which is still 4 Dec in UTC
    const rows = [sale("2026-12-04T18:29:59.000Z", 10), sale("2026-12-04T18:30:00.000Z", 20), sale("2026-12-05T18:30:00.000Z", 40)];
    const d = await india(rows, [FREIGHT], "2026-12-04T19:00:00.000Z");
    expect(landedDrafts(d)[0]!.date).toBe(DAY);
    expect(linesOf(d)).toEqual(freightKept(90_000));
    // with all three in the books, the midnight sale counts too, but not the one of 6 Dec
    expect(linesOf({ ...d, journals: asJournals(d, (t) => t === "cogs") })).toEqual(freightKept(70_000));
  });
});

describe("the books", () => {
  const glAgrees = (d: PostingData, companyId: string, total: number) => {
    const all = { ...d, journals: asJournals(d, () => true) };
    const v = valuation(all as unknown as ValuationInputs, companyId, "2026-12-14");
    expect(v).toMatchObject({ ok: true, patch: { totalMinor: total, glMinor: total, problems: [] } });
  };

  it("stock value agrees with the books after sales, a return and late freight, and after part of a Singapore order cleared", async () => {
    // 60 left at Rs 110
    glAgrees(await india([sale("2026-12-01", 40), back("2026-12-03", 10), sale("2026-12-10", 10)]), "co-in", 660_000);
    // 6 left at (13300 + 1340) / 10 = 1464
    glAgrees(await singapore(customs("2026-12-03", 4), [SG_FREIGHT]), "co-sg", 8784);
  });

  it("the form's figures are those of the journal: money, pieces gone and pieces received", async () => {
    const d = await singapore([...customs("2026-12-03", 4), writeOff("2026-12-04", 1, { ownerId: "co-sg" }), sale("2026-12-04", 1)], [SG_FREIGHT, DUTY]);
    const lc = d.landedCosts![0]!;
    expect(goneCosts({ ...d, landedCosts: [] }, { ...lc, status: "draft" }, DAY)).toEqual([
      { companyId: "co-sg", currency: "SGD", amountMinor: 670, gone: 5, total: 10 },
      { companyId: "co-in", currency: "INR", amountMinor: 12_500, gone: 1, total: 4 },
    ]);
    expect(landedDrafts(d).map((x) => x.lines.filter((l) => l.account.startsWith("50")).reduce((s, l) => s + l.debit, 0))).toEqual([670, 12_500]);
  });

  it("a landed cost with no receipt, or that cannot be shared out, is an exception and posts nothing", async () => {
    const d = await india([sale("2026-12-01", 30)]);
    const reasons = (x: PostingData) => pendingPostings(x).exceptions.filter((e) => e.sourceType === "landed-cost").map((e) => e.reason);
    const lost = { ...d, receipts: [] };
    expect([linesOf(lost), reasons(lost)]).toEqual([undefined, ["The receipt for this landed cost no longer exists."]]);
    const weightless = { ...d, landedCosts: [{ ...d.landedCosts![0]!, lineWeights: {} }] };
    expect([linesOf(weightless), reasons(weightless)]).toEqual([undefined, ["Enter the weight of each line."]]);
  });
});
