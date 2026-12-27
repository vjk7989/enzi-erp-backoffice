// E31.3 edges (AC1-4, rule R2, spec "E31.3"): sent goods returns in the posting run. Figures by hand, in minor units.
// Seed rates used: USD-SGD 1.33 (1 Nov), 1.34 (1 Dec), 1.35 (8 Dec); USD-INR 83.2 (1 Nov), 83.6 (8 Dec); SGD-INR 62.4 (1 Nov), 62.2 (1 Dec), 62 (8 Dec).
// Tests run in India time. An average is over everything received up to the sent date.
import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import { apAgeing, openCredits } from "@enzi/domain/finance/payables";
import { vendorStatement } from "@enzi/domain/finance/vendor-statement";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { acknowledgeReturn, recordSupplierCredit, sendReturn, settleReturn, type ReturnNote } from "@enzi/domain/procurement/return-note";
import type { Movement } from "@enzi/domain/stock/ledger";

import { toPayableNote } from "./payment-runs/data";
import { loadPostingData, pendingPostings, postDrafts, type PostingData } from "./posting";

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const S = "sku-pace-tee-ember-s";
const M = "sku-pace-tee-ember-m";
const BONE = "sku-pace-tee-bone-m";
const TEE = "mat-gar-pace-tee";
const FABRIC = "mat-jer-ember";

beforeEach(() => localStorage.clear());

/** Seed books, rates, periods and materials with no business events, plus what the test adds. */
async function world(o: Partial<PostingData>): Promise<PostingData> {
  const d = await loadPostingData();
  return {
    ...d, journals: [], pos: [], receipts: [], invoices: [], jobberBills: [], productionOrders: [], advances: [], creditEvents: [], notes: [], landedCosts: [], taxInvoices: [], sales: [],
    orders: [], creditNotes: [], creditEntries: [], pointEntries: [], returns: [], sessions: [], movements: [], conversions: [], ...o,
  };
}

type In = { materialId?: string; rate: number; qty: number; size?: string };
const order = (companyId: string, currency: string, lines: In[]) =>
  ({
    id: "po-e3", number: "PO-E3", companyId, currency, supplierId: "sup-e3",
    lines: lines.map((l, i) => ({ id: `l${i}`, materialId: l.materialId ?? TEE, qty: l.qty, uom: "pcs", rate: l.rate, taxPct: 0, tolerancePct: 0 })),
  }) as unknown as PurchaseOrder;
/** Garment lines carry one size; fabric lines have none. */
const received = (id: string, receivedOn: string, lines: In[], from = 0) =>
  ({
    id, number: `GRN-${id}`, status: "posted", poId: "po-e3", locationId: "loc-bhiwandi", receivedOn,
    lines: lines.map((l, i) => ({ poLineId: `l${from + i}`, materialId: l.materialId ?? TEE, uom: "pcs", qty: l.qty, qc: "passed", ...(l.materialId ? {} : { sizes: [{ size: l.size ?? "S", qty: l.qty }] }) })),
  }) as unknown as Receipt;
const back = (qty: number, rate: number, taxPct = 0, materialId = TEE): ReturnNote["lines"][number] => ({ poLineId: "l0", materialId, description: "Tee", qty, uom: "pcs", rate, taxPct });
const grt = (currency: string, lines: ReturnNote["lines"], o: Partial<ReturnNote> = {}): ReturnNote => ({
  id: "grt-e3", number: "GRT-000003", type: "goods-return", supplierId: "sup-e3", poId: "po-e3", lines, reason: "Faulty", currency, fxRate: 1, status: "sent",
  raisedOn: "2026-12-01", sent: { on: "2026-12-10", locationId: "loc-bhiwandi" }, history: [], createdAt: finance.at, updatedAt: finance.at, ...o,
});
let n = 0;
const left = (skuId: string, qty: number, o: Partial<Movement> = {}): Movement => {
  const at = "2026-12-10T06:00:00.000Z";
  return { id: `mv-e313-${++n}`, at, skuId, locationId: "loc-bhiwandi", state: "rejected", ownerId: "co-in", qty: -qty, kind: "supplier-return", refType: "return-note", refId: "grt-e3", by: "Farah Khan", createdAt: at, updatedAt: at, ...o };
};
const freight = (rc: Receipt, on: string): LandedCost => ({
  id: "lc-e3", number: "LC-E3", receiptId: rc.id, charges: [{ kind: "freight", amount: 1000, currency: "USD", payerCompanyId: "co-sg" }], lineWeights: { l0: 5, l1: 5 }, status: "posted",
  history: [{ at: `${on}T05:30:00.000Z`, by: "Farah Khan", text: "Farah Khan posted the landed cost." }], createdAt: finance.at, updatedAt: finance.at,
});

/** The return's journals by company: account to debit less credit. Every journal must balance and name an account once. */
function booked(d: PostingData) {
  const out: Record<string, Record<string, number>> = {};
  for (const x of pendingPostings(d).drafts.filter((y) => y.source.type === "debit-note")) {
    expect(x.lines.reduce((s, l) => s + l.debit - l.credit, 0)).toBe(0);
    out[x.companyId] = Object.fromEntries(x.lines.map((l) => [l.account, l.debit - l.credit]));
    expect(Object.keys(out[x.companyId]!)).toHaveLength(x.lines.length);
  }
  return out;
}
const refusals = (d: PostingData) => pendingPostings(d).exceptions.filter((e) => e.sourceId === "grt-e3").map((e) => e.reason);

/** India bought 10 S at Rs 110 and sends all back at Rs 105 plus 5 %. */
const simple = (note: Partial<ReturnNote> = {}) => {
  const lines = [{ rate: 110, qty: 10 }];
  return world({ pos: [order("co-in", "INR", lines)], receipts: [received("r", "2026-11-30", lines)], notes: [grt("INR", [back(10, 105, 5)], note)], movements: [left(S, 10)] });
};
// Credit 105000 + 5250 tax = 110250; cost 10 x 11000 = 110000; 5000 short. Singapore: 110250 / 62 = 1778.2.
const SIMPLE = { "co-in": { "2500": 110_250, "1400": -5250, "1300": -110_000, "5100": 5000 }, "co-sg": { "2000": 1778, "1250": -1778 } };

it("AC1: a Singapore return of garments and fabric leaves at the average with freight, and the credit takes the sent-date rate", async () => {
  // Bought 30 Nov: 10 tees at USD 10 and 20 of fabric at USD 5, each 10000 x 1.33 = 13300. Freight USD 10, half each: 500 x 1.34 = 670.
  const lines = [{ rate: 10, qty: 10 }, { materialId: FABRIC, rate: 5, qty: 20 }];
  const rc = received("r", "2026-11-30", lines);
  const own = { ownerId: "co-sg" };
  const base = await world({
    pos: [order("co-sg", "USD", lines)], receipts: [rc], landedCosts: [freight(rc, "2026-12-05")],
    notes: [grt("USD", [back(4, 10, 9), back(6, 5, 9, FABRIC)])], movements: [left(S, 4, own), left(FABRIC, 6, own)],
  });
  // Credit USD 40 + 30 + 6.30 tax = 7630 x 1.35 (not 1.34 of the raised date) = 10300.5 = 10301; tax 850.54 = 851; before tax 9450.
  // Cost 13970 x 4/10 = 5588 and 13970 x 6/20 = 4191, together 9779: 329 short.
  expect(booked(base)).toEqual({ "co-sg": { "2000": 10_301, "1400": -851, "1320": -5588, "1310": -4191, "5100": 329 } });
  // Freight posted the day after is not in the average: 5320 + 3990 = 9310, so 140 over.
  expect(booked({ ...base, landedCosts: [freight(rc, "2026-12-11")] })).toEqual({ "co-sg": { "2000": 10_301, "1400": -851, "1320": -5320, "1310": -3990, "5100": -140 } });
});

it("AC1: an India order in dollars posts 2500 in India and 2000 against 1250 in Singapore, with the foreign amounts kept", async () => {
  const lines = [{ rate: 10, qty: 10 }];
  const d = await world({ pos: [order("co-in", "USD", lines)], receipts: [received("r", "2026-11-30", lines)], notes: [grt("USD", [back(3, 10, 5)])], movements: [left(S, 3)] });
  // Credit USD 31.50 x 83.6 = 263340, tax 150 x 83.6 = 12540, before tax 250800. Cost 3 x 1000 x 83.2 = 249600: 1200 over. 263340 / 62 = 4247.4.
  expect(booked(d)).toEqual({ "co-in": { "2500": 263_340, "1400": -12_540, "1300": -249_600, "5100": -1200 }, "co-sg": { "2000": 4247, "1250": -4247 } });
  const fx = pendingPostings(d).drafts.filter((x) => x.source.type === "debit-note").flatMap((x) => x.lines.flatMap((l) => (l.fx ? [[l.account, l.fx.currency, l.fx.amount]] : [])));
  expect(fx).toEqual([["2500", "USD", 3150], ["2000", "INR", 263_340], ["1250", "INR", 263_340]]);
});

/** 10 S at Rs 110 and 5 M at Rs 200; 4 S leave from one bin and 3 from another, with 2 M. */
const mixed = (extra: Movement[] = []) => {
  const lines = [{ rate: 110, qty: 10 }, { rate: 200, qty: 5, size: "M" }];
  return world({
    pos: [order("co-in", "INR", lines)], receipts: [received("r", "2026-11-30", lines)], notes: [grt("INR", [back(7, 105), back(2, 200)])],
    movements: [left(S, 4, { binId: "bin-a" }), left(S, 3, { binId: "bin-b", state: "ready" }), left(M, 2), ...extra],
  });
};

it("AC1: two rows of one SKU from two bins and another size are added up; stock of another note is left out", async () => {
  // Cost 4 x 11000 + 3 x 11000 + 2 x 20000 = 117000. Credit 73500 + 40000 = 113500: 3500 short. 113500 / 62 = 1830.6.
  expect(booked(await mixed([left(S, 1, { refId: "grt-other" })]))).toEqual({ "co-in": { "2500": 113_500, "1300": -117_000, "5100": 3500 }, "co-sg": { "2000": 1831, "1250": -1831 } });
});

it("AC4: one SKU with no cost among several stops the whole note and is named", async () => {
  const d = await mixed([left(BONE, 1)]);
  expect(booked(d)).toEqual({});
  expect(refusals(d)).toEqual([expect.stringContaining(BONE)]);
});

it("AC4: a sent note with no stock rows is an exception; a return only raised posts nothing and is no exception", async () => {
  const d = await simple();
  const bare = { ...d, movements: [] };
  expect(booked(bare)).toEqual({});
  expect(refusals(bare)).toEqual([expect.stringContaining("GRT-000003")]);
  const raised = { ...bare, notes: [grt("INR", [back(10, 105, 5)], { status: "raised", sent: undefined })] };
  expect([booked(raised), refusals(raised)]).toEqual([{}, []]);
});

it("AC1: a short send just after midnight in India posts only what left, on the local day", async () => {
  // 18:45 UTC on 30 Nov is 00:15 on 1 Dec in India.
  const ctx: Ctx = { user: { id: "usr-w", name: "Wasim", role: "warehouse" }, at: "2026-11-30T18:45:00.000Z" };
  const raised = grt("INR", [back(10, 105, 5)], { status: "raised", sent: undefined, raisedOn: "2026-11-29" });
  const r = sendReturn(raised, [{ skuId: S, state: "rejected", have: 10, qty: 4 }], { ownerId: "co-in", locationId: "loc-bhiwandi", skuIdsByLine: [[S]] }, ctx);
  if (!r.ok) throw new Error(r.error);
  const d = await world({
    pos: [order("co-in", "INR", [{ rate: 110, qty: 10 }, { rate: 130, qty: 10 }])],
    receipts: [received("r1", "2026-11-30", [{ rate: 110, qty: 10 }]), received("r2", "2026-12-01", [{ rate: 130, qty: 10 }], 1)],
    notes: [{ ...raised, ...r.patch.patch }],
    movements: r.patch.movements.map((m) => ({ ...left(S, 4), ...m })),
  });
  // On 1 Dec the average is (110000 + 130000) / 20 = 12000 (on 30 Nov it was 11000): cost 48000.
  // Credit 4 x 10500 = 42000 + 2100 tax = 44100: 6000 short. 44100 / 62.2 = 709.0 (at the November rate it would be 707).
  expect(booked(d)).toEqual({ "co-in": { "2500": 44_100, "1400": -2100, "1300": -48_000, "5100": 6000 }, "co-sg": { "2000": 709, "1250": -709 } });
  expect(pendingPostings(d).drafts.filter((x) => x.source.type === "debit-note").map((x) => x.date)).toEqual(["2026-12-01", "2026-12-01"]);
});

it("AC2: acknowledging and settling later post nothing more, and a supplier credit is refused", async () => {
  const d = await simple();
  const sent = d.notes[0]!;
  const drafts = pendingPostings(d).drafts.filter((x) => x.source.type === "debit-note");
  expect(await postDrafts({ drafts, exceptions: [] }, finance)).toMatchObject({ posted: 2, exceptions: [] });
  const { journals } = await loadPostingData();

  expect(recordSupplierCredit(sent, { ref: "SCN-1", date: "2026-12-12", amount: 1102.5 }, [], finance).ok).toBe(false);
  const ack = acknowledgeReturn(sent, finance);
  if (!ack.ok) throw new Error(ack.error);
  const acknowledged = { ...sent, ...ack.patch };
  const done = settleReturn(acknowledged, finance);
  if (!done.ok) throw new Error(done.error);
  const settled = { ...acknowledged, ...done.patch };
  for (const note of [sent, acknowledged, settled]) {
    const after = { ...d, journals, notes: [note] };
    expect([booked(after), refusals(after)]).toEqual([{}, []]);
  }
  // Not posted until it was settled: still the sent day and the same figures.
  const late = { ...d, notes: [settled] };
  expect(booked(late)).toEqual(SIMPLE);
  expect(pendingPostings(late).drafts.find((x) => x.source.type === "debit-note")).toMatchObject({ date: "2026-12-10", memo: "GRT-000003 sent" });
});

it("AC3: an old goods return, a debit note and a credited request post at the note's price as before", async () => {
  const history = [{ at: "2026-12-09T06:00:00.000Z", by: "Farah Khan", text: "Farah Khan recorded that the supplier acknowledged it." }];
  const old = { status: "acknowledged" as const, sent: undefined, history };
  const post = async (o: Partial<ReturnNote>) => {
    const d = { ...(await simple({ ...old, ...o })), movements: [] };
    return [booked(d)["co-in"], pendingPostings(d).drafts.find((x) => x.source.type === "debit-note")?.date];
  };
  // Goods at the note's price, not at the cost of 110000, and no 5100.
  expect(await post({})).toEqual([{ "2500": 110_250, "1300": -105_000, "1400": -5250 }, "2026-12-09"]);
  // Shortage 2 x 105 = 21000 + 1050 tax to 5100 and 1400; penalty of Rs 500 to 4200.
  const penalty = { description: "Late delivery penalty: 2 days", qty: 1, uom: "pcs" as const, rate: 500, taxPct: 0 };
  expect(await post({ type: "debit-note", lines: [back(2, 105, 5), penalty] })).toEqual([{ "2500": 72_050, "5100": -21_000, "1400": -1050, "4200": -50_000 }, "2026-12-09"]);
  // The request posts on the date of the supplier's credit note, and not at all without one.
  const request = { type: "credit-note-request" as const, lines: [back(2, 105, 5)] };
  expect(await post({ ...request, supplierCredit: { ref: "SCN-1", date: "2026-12-03", amount: 220.5 } })).toEqual([{ "2500": 22_050, "5100": -21_000, "1400": -1050 }, "2026-12-03"]);
  expect(await post(request)).toEqual([undefined, undefined]);
});

it("R2: a closed month or a locked module in either book is an exception for both; a lock to the day before is not", async () => {
  const d = await simple();
  const lock = (companyId: string, through: string) => ({ ...d, locks: [{ id: "lk", companyId, module: "buying" as const, through, history: [], createdAt: finance.at, updatedAt: finance.at }] });
  const closed = { ...d, periods: d.periods.map((p) => (p.companyId === "co-sg" && p.start === "2026-12-01" ? { ...p, status: "closed" as const } : p)) };
  for (const [data, why] of [[closed, /closed/i], [lock("co-in", "2026-12-10"), /locked/], [lock("co-sg", "2026-12-10"), /locked/]] as const) {
    expect(booked(data)).toEqual({});
    expect(refusals(data)).toEqual([expect.stringMatching(why)]);
  }
  expect(booked(lock("co-in", "2026-12-09"))).toEqual(SIMPLE);
});

it("R2: free goods sent back at a price of zero have nothing to post and are no exception", async () => {
  // Received at a rate of 0, so the cost is 0 and the credit is 0: there is no journal line to write.
  const lines = [{ rate: 0, qty: 10 }];
  const d = await world({ pos: [order("co-in", "INR", lines)], receipts: [received("r", "2026-11-30", lines)], notes: [grt("INR", [back(10, 0, 5)])], movements: [left(S, 10)] });
  expect([booked(d), refusals(d)]).toEqual([{}, []]);
});

// Today's rule (ADR-217 addendum 1): goods returns stay out of payables, so the books and payables differ by a sent return.
// That difference is a logged question for the founder; change this test only with the answer.
it("ADR-217: a sent return lowers 2000 in the books and is not in open credits, aging or the vendor statement", async () => {
  const lines = [{ rate: 10, qty: 10 }];
  const note = grt("USD", [back(3, 10, 5)]);
  const d = await world({ pos: [order("co-sg", "USD", lines)], receipts: [received("r", "2026-11-30", lines)], notes: [note], movements: [left(S, 3, { ownerId: "co-sg" })] });
  // 3 x USD 10 + 5 % = USD 31.50, which the books debit on 2000 in the supplier's currency.
  const payable = pendingPostings(d).drafts.find((x) => x.source.type === "debit-note")?.lines.find((l) => l.account === "2000");
  // 3150 x 1.35 = 4252.5 = 4253 Singapore cents.
  expect(payable).toMatchObject({ debit: 4253, credit: 0, fx: { currency: "USD", amount: 3150 } });
  const notes = [toPayableNote(note)];
  const statement = vendorStatement({ invoices: [], notes, runs: [], events: [], supplierId: "sup-e3", currency: "USD", from: "2026-12-01", to: "2026-12-31" });
  expect({
    openCredits: openCredits(notes, []).map((c) => c.totalMinor),
    aging: apAgeing([], notes, "2026-12-31"),
    statement,
  }).toEqual({ openCredits: [], aging: [], statement: { opening: 0, rows: [], closing: 0 } });
});

it("E40.3: fabric bought in metres and kept in kilos leaves at the cost of the kilos that left", async () => {
  // 300 m at Rs 300 = Rs 90,000 = 65.217 kg.
  const lines = [{ materialId: FABRIC, rate: 300, qty: 300 }];
  const po = order("co-in", "INR", lines);
  const rc = received("r", "2026-11-30", lines);
  const inMetres = { ...po, lines: po.lines.map((l) => ({ ...l, uom: "m" as const })) };
  const inKilos = { ...rc, lines: rc.lines.map((l) => ({ ...l, uom: "m" as const, stock: { qty: 65.217, uom: "kg" as const } })) };
  const raised = grt("INR", [{ ...back(100, 300, 5, FABRIC), uom: "m" }], { status: "raised", sent: undefined, receiptId: "r" });
  const after = async (kg: number) => {
    const r = sendReturn(raised, [{ skuId: FABRIC, state: "rejected", have: 21.739, qty: kg }], { ownerId: "co-in", locationId: "loc-bhiwandi", skuIdsByLine: [[FABRIC]], receipts: [inKilos] }, { ...finance, at: "2026-12-10T06:00:00.000Z" });
    if (!r.ok) throw new Error(r.error);
    return booked(await world({ pos: [inMetres], receipts: [inKilos], notes: [{ ...raised, ...r.patch.patch }], movements: r.patch.movements.map((m) => ({ ...left(FABRIC, kg), ...m })) }));
  };
  // One roll of three: cost a third, Rs 30,000, and the credit 100 x 300 is the same. 3150000 / 62 = 50806.45.
  expect(await after(21.739)).toEqual({ "co-in": { "2500": 3_150_000, "1400": -150_000, "1310": -3_000_000 }, "co-sg": { "2000": 50_806, "1250": -50_806 } });
  // 10 kg = 46 m: cost 9000000 x 10 / 65.217 = 1380008.3; credit 46 x 300 = 1380000 + 69000 tax; 8 short. 1449000 / 62 = 23371.0.
  expect(await after(10)).toEqual({ "co-in": { "2500": 1_449_000, "1400": -69_000, "1310": -1_380_008, "5100": 8 }, "co-sg": { "2000": 23_371, "1250": -23_371 } });
});
