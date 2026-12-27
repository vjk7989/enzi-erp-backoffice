// E26.7 edges (AC1-5, rules R6, R7, R11, R13-R15a, section 4 of the E25+E26 epic). Every figure by hand: journals in rupees, balances in paise.
// Stock: 200 tees at 320 received on 30 Nov. Delivery 1 is 100 tees at 800 + 5% = 84,000. Tests run in India time.
import { vi } from "vitest";

import type { Journal } from "@enzi/domain/finance/journal";
import { trialBalance } from "@enzi/domain/finance/journal";
import type { LandedCost } from "@enzi/domain/finance/landed-cost";
import { openInvoices, owedMinor, receivableCheck, type CustomerReceipt, type ReceivableInvoice } from "@enzi/domain/finance/receivables";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { Movement } from "@enzi/domain/stock/ledger";

import { issueCreditNote, issueTaxInvoice } from "../selling/tax-invoices/data";
import { journalRepo } from "./data";
import { valuation } from "./landed-costs/data";
import { loadPostingData, pendingPostings, postDrafts, type PostingData } from "./posting";
import { cancelReceipt, saveReceipt, splitReceipt, writeOff } from "./receivables/data";

const SKU = "sku-pace-tee-ember-s";
const TODAY = "2026-12-31";
const as = (role: string): Ctx => ({ user: { id: `usr-${role}`, name: role, role } as Ctx["user"], at: "2026-12-28T10:00:00.000Z" });

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

const row = (id: string, day: string, qty: number, over: Partial<Movement> = {}) => {
  const at = day.includes("T") ? day : `${day}T06:00:00.000Z`;
  return { id, at, createdAt: at, skuId: SKU, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "sale", refType: "business-delivery", refId: "BO-000001-1", ...over } as Movement;
};
const goodsBack = (id: string, day: string, qty: number, refId = "BO-000001-1-R1") => row(id, day, qty, { kind: "sale-return", refType: "business-return", refId });
type Tax = { cgst?: number; sgst?: number; igst?: number };
const totals = (taxable: number, t: Tax) => ({ taxable, cgst: 0, sgst: 0, igst: 0, ...t, total: taxable + (t.cgst ?? 0) + (t.sgst ?? 0) + (t.igst ?? 0) });
const invoice = (id: string, date: string, taxable = 80_000, tax: Tax = { cgst: 2_000, sgst: 2_000 }, over: object = {}) =>
  ({ id, number: id.toUpperCase(), date, totals: totals(taxable, tax), lines: [], refType: "business-delivery", refId: "BO-000001-1", customerId: "bc-1", dueOn: "2027-01-18", ...over }) as unknown as PostingData["taxInvoices"][number];
const note = (id: string, date: string, of: string, taxable = 8_000, tax: Tax = { cgst: 200, sgst: 200 }) =>
  ({ id, number: id.toUpperCase(), date, totals: totals(taxable, tax), lines: [], originalInvoiceNumber: of.toUpperCase(), createdAt: `${date}T06:00:00.000Z` }) as unknown as PostingData["creditNotes"][number];
const money = (id: string, on: string, amountMinor: number, uses: Record<string, number> = {}, over: Partial<CustomerReceipt> = {}): CustomerReceipt => ({
  id, number: id.toUpperCase(), customerId: "bc-1", kind: "receipt", on, amountMinor, ledgerCode: "1100",
  allocations: Object.entries(uses).map(([invoiceId, a]) => ({ invoiceId, amountMinor: a })), createdAt: "", updatedAt: "", ...over,
});
const cancelledOn = (on: string) => ({ cancelled: { on, reason: "Bounced", by: "Farah Khan" } });

/** The seeded books, periods, chart and rates, with no business events but these. */
async function world(over: Partial<PostingData> = {}): Promise<PostingData> {
  const d = await loadPostingData();
  const po = { id: "po-s", number: "PO-S", companyId: "co-in", currency: "INR", lines: [{ id: "l1", materialId: "mat-gar-pace-tee", qty: 200, uom: "pcs", rate: 320, taxPct: 0, tolerancePct: 0 }] } as unknown as PurchaseOrder;
  const rc = { id: "rcp-s", number: "GRN-S", status: "posted", poId: "po-s", receivedOn: "2026-11-30", lines: [{ poLineId: "l1", materialId: "mat-gar-pace-tee", uom: "pcs", qty: 200, qc: "passed", sizes: [{ size: "S", qty: 200 }] }] } as unknown as Receipt;
  return {
    ...d, journals: [], pos: [po], receipts: [rc], landedCosts: [], claims: [], invoices: [], notes: [], taxInvoices: [], sales: [], orders: [], creditNotes: [], creditEntries: [], pointEntries: [],
    returns: [], sessions: [], conversions: [], advances: [], creditEvents: [], jobberBills: [], productionOrders: [], customerReceipts: [], ...over,
    movements: [row("mv-in", "2026-11-30", 200, { kind: "receipt", refType: undefined, refId: undefined }), ...(over.movements ?? [])],
  };
}

const text = (x: { date: string; lines: readonly { account: string; debit: number; credit: number }[] }) =>
  `${x.date} ${x.lines.map((l) => (l.debit ? `Dr ${l.account} ${l.debit / 100}` : `Cr ${l.account} ${l.credit / 100}`)).join(", ")}`;
/** Pending journals by source key; the purchase itself is left out. */
const pending = (d: PostingData) => Object.fromEntries(pendingPostings(d).drafts.filter((x) => x.source.type !== "receipt").map((x) => [x.source.key, text(x)]));
const held = (d: PostingData) => pendingPostings(d).exceptions.map((e) => [e.sourceType, e.sourceId]);
/** One run of the poster on data in memory. */
const run = (d: PostingData): PostingData => ({
  ...d,
  journals: [...d.journals, ...pendingPostings(d).drafts.map((x, i) => ({ ...x, number: `JE-${d.journals.length + i}`, periodId: "p", by: "u", at: "2026-12-28T10:00:00.000Z" }) as unknown as Journal)],
});
/** 1200 in the books, what the customers owe, and the check on the page. */
function receivables(d: PostingData, customers = ["bc-1"]) {
  const receipts = d.customerReceipts ?? [];
  const open = openInvoices(d.taxInvoices as readonly ReceivableInvoice[], d.creditNotes, receipts, TODAY);
  const check = receivableCheck(trialBalance(d.journals, { companyId: "co-in", from: "2026-04-01", to: TODAY }), open, receipts);
  return { books: check.gl, owed: customers.reduce((n, c) => n + owedMinor(c, open, receipts), 0), difference: check.difference };
}
const agree = (minor: number) => ({ books: minor, owed: minor, difference: 0 });

describe("1200 and what customers owe (section 4)", () => {
  it("agree after every step, with a run after each one", async () => {
    const inv = invoice("inv-1", "2026-12-19");
    const paid = money("rct-1", "2026-12-20", 5_000_000, { "inv-1": 5_000_000 });
    const lost = money("rct-2", "2026-12-23", 2_560_000, { "inv-1": 2_560_000 }, { kind: "write-off", ledgerCode: "6600", note: "Closed down" });
    let d = run(await world({ taxInvoices: [inv], movements: [row("out", "2026-12-19", -100)] }));
    const steps: [Partial<PostingData>, Record<string, string>, number][] = [
      [{ customerReceipts: [paid] }, { "customer-receipt:rct-1": "2026-12-20 Dr 1100 50000, Cr 1200 50000" }, 3_400_000],
      [{ creditNotes: [note("cn-1", "2026-12-21", "inv-1")] }, { "credit-note:cn-1": "2026-12-21 Dr 4050 8000, Dr 2200 200, Dr 2210 200, Cr 1200 8400" }, 2_560_000],
      [{ customerReceipts: [paid, lost] }, { "customer-write-off:rct-2": "2026-12-23 Dr 6600 25600, Cr 1200 25600" }, 0],
      // the ruling: a cancelled write-off is Dr 1200 / Cr 6600
      [{ customerReceipts: [paid, { ...lost, ...cancelledOn("2026-12-24") }] }, { "customer-receipt-cancel:rct-2": "2026-12-24 Dr 1200 25600, Cr 6600 25600" }, 2_560_000],
      [{ customerReceipts: [{ ...paid, ...cancelledOn("2026-12-26") }, { ...lost, ...cancelledOn("2026-12-24") }] }, { "customer-receipt-cancel:rct-1": "2026-12-26 Dr 1200 50000, Cr 1100 50000" }, 7_560_000],
    ];
    expect(receivables(d)).toEqual(agree(8_400_000));
    for (const [change, journal, balance] of steps) {
      d = { ...d, ...change };
      expect(pending(d)).toEqual(journal);
      d = run(d);
      expect(receivables(d)).toEqual(agree(balance));
      expect(pending(d)).toEqual({});
      expect(held(d)).toEqual([]);
    }
  });

  it("an advance before any invoice makes 1200 negative; using it later posts nothing (R11)", async () => {
    const advance = money("rct-1", "2026-12-10", 9_000_000);
    let d = run(await world({ customerReceipts: [advance] }));
    expect(receivables(d)).toEqual(agree(-9_000_000));
    d = run({ ...d, taxInvoices: [invoice("inv-1", "2026-12-19")] });
    expect(receivables(d)).toEqual(agree(-600_000));
    d = { ...d, customerReceipts: [{ ...advance, allocations: [{ invoiceId: "inv-1", amountMinor: 8_400_000 }] }] };
    expect(pending(d)).toEqual({});
    expect(receivables(d)).toEqual(agree(-600_000));
  });

  it("adds up over two customers, one ahead and one behind", async () => {
    const d = run(await world({
      taxInvoices: [invoice("inv-1", "2026-12-19"), invoice("inv-2", "2026-12-20", 1_000, { igst: 50 }, { customerId: "bc-2", refId: "BO-000002-1" })],
      customerReceipts: [money("rct-1", "2026-12-20", 200_000, { "inv-2": 105_000 }, { customerId: "bc-2" })],
    }));
    // 84,000 owed by the first; the second paid 2,000 on 1,050
    expect(receivables(d, ["bc-1", "bc-2"])).toEqual(agree(8_305_000));
  });
});

describe("tax and cost", () => {
  it("a delivery to Karnataka and its return use IGST only", async () => {
    const d = await world({ taxInvoices: [invoice("inv-1", "2026-12-19", 80_000, { igst: 4_000 })], creditNotes: [note("cn-1", "2026-12-21", "inv-1", 8_000, { igst: 400 })] });
    expect(pending(d)).toEqual({
      "business-invoice:inv-1": "2026-12-19 Dr 1200 84000, Cr 4020 80000, Cr 2220 4000",
      "credit-note:cn-1": "2026-12-21 Dr 4050 8000, Dr 2220 400, Cr 1200 8400",
    });
  });

  it("two deliveries of one order post their own invoice and cost, with a run in between; -1 is not taken for -10", async () => {
    const tenth = { taxInvoices: [invoice("inv-10", "2026-12-19", 4_000, { cgst: 100, sgst: 100 }, { refId: "BO-000001-10" })], movements: [row("ten", "2026-12-19", -5, { refId: "BO-000001-10" })] };
    const d = run(await world(tenth));
    const both = { ...d, taxInvoices: [...d.taxInvoices, invoice("inv-1", "2026-12-19")], movements: [...d.movements, row("one", "2026-12-19", -100)] };
    const next = pending(both);
    expect(Object.values(next).sort()).toEqual(["2026-12-19 Dr 1200 84000, Cr 4020 80000, Cr 2200 2000, Cr 2210 2000", "2026-12-19 Dr 5000 32000, Cr 1300 32000"]);
    expect(pending(run(both))).toEqual({});
  });

  it("one delivery from two bins is one cost journal; the step that frees the reserved pieces posts nothing", async () => {
    const free = { kind: "state-change", refType: "sales-order", refId: "bo-1" } as unknown as Partial<Movement>;
    const d = await world({ movements: [row("r1", "2026-12-19", -100, { ...free, state: "reserved" } as Partial<Movement>), row("r2", "2026-12-19", 100, free), row("a", "2026-12-19", -60), row("b", "2026-12-19", -40, { locationId: "loc-bhiwandi-b" })] });
    expect(Object.values(pending(d))).toEqual(["2026-12-19 Dr 5000 32000, Cr 1300 32000"]);
  });

  it("a delivery just after midnight in India costs on the new day", async () => {
    const d = await world({ movements: [row("late", "2026-12-18T18:29:59.000Z", -1), row("early", "2026-12-18T18:30:00.000Z", -2, { refId: "BO-000001-2" })] });
    expect(Object.values(pending(d)).sort()).toEqual(["2026-12-18 Dr 5000 320, Cr 1300 320", "2026-12-19 Dr 5000 640, Cr 1300 640"]);
  });
});

describe("dates and closed books", () => {
  const status = (d: PostingData, month: string, s: "open" | "closed") => d.periods.map((p) => (p.companyId === "co-in" && p.start.startsWith(month) ? { ...p, status: s } : p));
  const bounced = money("rct-1", "2026-12-20", 5_000_000, {}, cancelledOn("2027-01-02"));

  it("a receipt cancelled before any run posts both journals, also when both are on one day", async () => {
    const d = await world({ customerReceipts: [money("rct-1", "2026-12-20", 5_000_000, {}, cancelledOn("2026-12-20"))] });
    expect(pending(d)).toEqual({ "customer-receipt:rct-1": "2026-12-20 Dr 1100 50000, Cr 1200 50000", "customer-receipt-cancel:rct-1": "2026-12-20 Dr 1200 50000, Cr 1100 50000" });
  });

  it("a closed month holds back the receipt or its reverse alone, and it posts once the month is open again", async () => {
    // the purchase of November is posted, so the books started before December
    const d = run(await world());
    const all = { ...d, customerReceipts: [bounced] };
    const decClosed = { ...all, periods: status(d, "2026-12", "closed") };
    expect(Object.keys(pending(decClosed))).toEqual(["customer-receipt-cancel:rct-1"]);
    expect(held(decClosed)).toEqual([["customer-receipt", "rct-1"]]);
    expect(pendingPostings(decClosed).exceptions[0]).toMatchObject({ date: "2026-12-20", companyId: "co-in", href: "/money/receivables", reason: "co-in-2026-09 is closed; nothing can be posted on 2026-12-20." });
    const janClosed = { ...all, periods: status(d, "2027-01", "closed") };
    expect(Object.keys(pending(janClosed))).toEqual(["customer-receipt:rct-1"]);
    expect(held(janClosed)).toEqual([["customer-receipt-cancel", "rct-1"]]);
    const reopened = { ...run(decClosed), periods: d.periods };
    expect(Object.keys(pending(reopened))).toEqual(["customer-receipt:rct-1"]);
    expect(pending(run(reopened))).toEqual({});
  });

  it("a lock on Money stops the receipt of its last day, not the reverse a day later, and no invoice", async () => {
    const lock = { id: "lk", companyId: "co-in", module: "money", through: "2026-12-20", history: [], createdAt: "", updatedAt: "" };
    const d = await world({ taxInvoices: [invoice("inv-1", "2026-12-19")], customerReceipts: [money("rct-1", "2026-12-20", 5_000_000, {}, cancelledOn("2026-12-21"))], locks: [lock] as unknown as PostingData["locks"] });
    expect(Object.keys(pending(d)).sort()).toEqual(["business-invoice:inv-1", "customer-receipt-cancel:rct-1"]);
    expect(held(d)).toEqual([["customer-receipt", "rct-1"]]);
  });

  it("an invoice whose parts do not add up waits as an exception; the rest still posts", async () => {
    const bad = invoice("inv-bad", "2026-12-19");
    const d = await world({ taxInvoices: [{ ...bad, totals: { ...bad.totals, total: 84_000.01 } }, invoice("inv-1", "2026-12-19")] });
    expect(Object.keys(pending(d))).toEqual(["business-invoice:inv-1"]);
    expect(held(d)).toEqual([["business-invoice", "inv-bad"]]);
  });
});

describe("web and till beside business documents", () => {
  const business: Partial<PostingData> = {
    taxInvoices: [invoice("inv-1", "2026-12-19")], creditNotes: [note("cn-1", "2026-12-21", "inv-1")],
    customerReceipts: [money("rct-1", "2026-12-20", 5_000_000, {}, cancelledOn("2026-12-22"))],
  };

  it("the seeded web and till events give the same journals and exceptions as without them", async () => {
    const seed = { ...(await loadPostingData()), journals: [] };
    const mixed = { ...seed, taxInvoices: [...business.taxInvoices!, ...seed.taxInvoices], creditNotes: [...business.creditNotes!, ...seed.creditNotes], customerReceipts: business.customerReceipts };
    const [before, after] = [pendingPostings(seed), pendingPostings(mixed)];
    const own = new Set(["business-invoice:inv-1", "credit-note:cn-1", "customer-receipt:rct-1", "customer-receipt-cancel:rct-1"]);
    expect(before.drafts.filter((x) => x.source.type === "web-invoice" || x.source.type === "pos-invoice").length).toBeGreaterThan(0);
    expect(after.drafts.filter((x) => !own.has(x.source.key))).toEqual(before.drafts);
    expect(after.drafts).toHaveLength(before.drafts.length + 4);
    expect(after.exceptions).toEqual(before.exceptions);
  });

  it("a web invoice, its credit note and a till sale keep their own accounts and never touch 1200 or 4020", async () => {
    const tax = { cgst: 25, sgst: 25 };
    const d = await world({
      taxInvoices: [...business.taxInvoices!, invoice("inv-w", "2026-12-19", 1_000, tax, { refType: "sales-order", refId: "SO-1" }), invoice("inv-p", "2026-12-19", 1_000, tax, { refType: "pos-sale", refId: "POS-1" })],
      creditNotes: [...business.creditNotes!, note("cn-w", "2026-12-21", "inv-w", 1_000, tax)],
      returns: [{ id: "ret-1", orderNumber: "SO-1", customerId: "c-1", creditNoteId: "cn-w", locationId: "loc-bhiwandi" }] as unknown as PostingData["returns"],
      creditEntries: [{ id: "ce-1", kind: "issue", ref: "ret-1", customerId: "c-1", amount: 1_050, at: "2026-12-21", createdAt: "2026-12-21T05:00:00.000Z" }] as unknown as PostingData["creditEntries"],
      sales: [{ id: "s-1", number: "POS-1", storeId: "loc-bhiwandi", tenders: [{ method: "cash", amount: 1_100 }], changeGiven: 50 }] as unknown as PostingData["sales"],
    });
    expect(pending(d)).toEqual({
      "business-invoice:inv-1": "2026-12-19 Dr 1200 84000, Cr 4020 80000, Cr 2200 2000, Cr 2210 2000",
      "web-invoice:inv-w": "2026-12-19 Dr 2300 1050, Cr 4010 1000, Cr 2200 25, Cr 2210 25",
      "pos-invoice:inv-p": "2026-12-19 Dr 1120 1050, Cr 4000 1000, Cr 2200 25, Cr 2210 25",
      "credit-note:cn-1": "2026-12-21 Dr 4050 8000, Dr 2200 200, Dr 2210 200, Cr 1200 8400",
      "credit-note:cn-w": "2026-12-21 Dr 4050 1000, Dr 2200 25, Dr 2210 25, Cr 2400 1050",
    });
  });
});

describe("a late landed cost (AC5)", () => {
  /** Freight of 1,000 on the 200 tees, posted on `on`. */
  const freight = (on: string) =>
    ({ id: "lc-1", number: "LC-1", receiptId: "rcp-s", status: "posted", lineWeights: { l1: 1 }, charges: [{ kind: "freight", amount: 100_000, currency: "INR", payerCompanyId: "co-in" }], history: [{ at: `${on}T05:30:00.000Z`, by: "x", text: "posted" }], createdAt: "", updatedAt: "" }) as unknown as LandedCost;
  const landed = (d: PostingData, on: string) => Object.entries(pending({ ...d, landedCosts: [freight(on)] })).find(([k]) => k.startsWith("landed-cost:"))?.[1];
  const value = (d: PostingData, asOf: string) => {
    const v = valuation({ ...d, landedCosts: d.landedCosts ?? [] }, "co-in", asOf);
    return v.ok ? [v.patch.totalMinor, v.patch.glMinor] : v.error;
  };
  const out = row("out", "2026-12-19", -100);

  it("after the delivery: half stays in stock, and stock value equals the books", async () => {
    const d = run(await world({ movements: [out] }));
    expect(landed(d, "2026-12-20")).toBe("2026-12-20 Dr 1300 500, Dr 5000 500, Cr 2150 1000");
    // 100 left at 320 plus 500
    expect(value(run({ ...d, landedCosts: [freight("2026-12-20")] }), "2026-12-20")).toEqual([3_250_000, 3_250_000]);
  });

  it("after the return: the 10 pieces back count as held, and stock value equals the books", async () => {
    const d = run(await world({ movements: [out, goodsBack("back", "2026-12-21", 10)] }));
    expect(landed(d, "2026-12-22")).toBe("2026-12-22 Dr 1300 550, Dr 5000 450, Cr 2150 1000");
    // 110 left at 320 plus 550
    expect(value(run({ ...d, landedCosts: [freight("2026-12-22")] }), "2026-12-22")).toEqual([3_575_000, 3_575_000]);
  });

  it("on the day itself a delivery or a return counts only once it is in the books", async () => {
    const fresh = await world({ movements: [out] });
    expect(landed(fresh, "2026-12-19")).toBe("2026-12-19 Dr 1300 1000, Cr 2150 1000");
    const sold = run(fresh);
    expect(landed(sold, "2026-12-19")).toBe("2026-12-19 Dr 1300 500, Dr 5000 500, Cr 2150 1000");
    const back = { ...sold, movements: [...sold.movements, goodsBack("back", "2026-12-21", 10)] };
    expect(landed(back, "2026-12-21")).toBe("2026-12-21 Dr 1300 500, Dr 5000 500, Cr 2150 1000");
    expect(landed(run(back), "2026-12-21")).toBe("2026-12-21 Dr 1300 550, Dr 5000 450, Cr 2150 1000");
  });
});

describe("saved documents through the real run", () => {
  const ALL = { pageSize: 1_000_000 };
  const day = (d: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${d}T06:00:00.000Z`) });
  const post = async (role = "finance") => postDrafts(pendingPostings(await loadPostingData()), as(role));
  const figures = async () => receivables(await loadPostingData());
  const line = (qty: number, unitPrice: number) => ({ skuId: "sku-1", hsn: "6109", description: "Tee", qty, unitPrice });
  const issue = (qty: number, unitPrice: number) =>
    issueTaxInvoice({
      series: "B", locationId: "loc-bhiwandi", date: "2026-12-19", recipient: { name: "Sample Traders", address: "1 Test Road" }, placeOfSupplyState: "MH",
      lines: [line(qty, unitPrice)], refType: "business-delivery", refId: "BO-000001-1", netPrices: true, customerId: "bc-1", dueOn: "2027-01-18",
    });

  it("the example stays equal to 1200, a double click posts once, and support posts nothing", async () => {
    day("2026-12-19");
    const inv = await issue(100, 800);
    expect(await post("support")).toMatchObject({ posted: 0, refusal: "Only finance or the founder can post." });
    expect(await figures()).toEqual({ books: 0, owed: 8_400_000, difference: -8_400_000 });
    const twice = await loadPostingData().then((d) => pendingPostings(d));
    const [a, b] = await Promise.all([postDrafts(twice, as("finance")), postDrafts(twice, as("finance"))]);
    expect([a.posted, b.posted]).toEqual([twice.drafts.length, 0]);
    expect(await figures()).toEqual(agree(8_400_000));

    day("2026-12-20");
    expect((await saveReceipt({ customerId: "bc-1", on: "2026-12-20", amountMinor: 5_000_000, ledgerCode: "1100", allocations: [] }, as("finance"))).ok).toBe(true);
    expect((await post()).posted).toBe(1);
    expect((await splitReceipt("rct-000001", [{ invoiceId: inv.id, amountMinor: 5_000_000 }], as("finance"))).ok).toBe(true);
    expect((await post()).posted).toBe(0);
    expect(await figures()).toEqual(agree(3_400_000));

    day("2026-12-21");
    await issueCreditNote(inv, [line(10, 800)], "2026-12-21");
    expect((await writeOff(inv.id, "Closed down", as("founder"))).ok).toBe(true);
    expect((await post()).posted).toBe(2);
    expect(await figures()).toEqual(agree(0));

    day("2026-12-22");
    expect((await cancelReceipt("rct-000002", "They pay after all", as("founder"))).ok).toBe(true);
    expect((await cancelReceipt("rct-000001", "Bounced", as("finance"))).ok).toBe(true);
    expect((await post()).posted).toBe(2);
    expect(await figures()).toEqual(agree(7_560_000));
    expect((await post()).posted).toBe(0);
    const on1200 = (await journalRepo.list(ALL)).items.flatMap((j) => j.lines.filter((l) => l.account === "1200").map((l) => (l.debit - l.credit) / 100));
    expect(on1200.sort((x, y) => x - y)).toEqual([-50_000, -25_600, -8_400, 25_600, 50_000, 84_000]);
  });

  it("odd paise: three pieces sent back one by one bring 1200 to exactly zero", async () => {
    day("2026-12-19");
    // 3 at 333.35 = 1,000.05; 2.5% each way = 25.00; total 1,050.05
    const inv = await issue(3, 333.35);
    await post();
    expect(await figures()).toEqual(agree(105_005));
    for (const d of ["2026-12-20", "2026-12-21", "2026-12-22"]) {
      await issueCreditNote(inv, [line(1, 333.35)], d);
      expect((await post()).posted).toBe(1);
      expect((await figures()).difference).toBe(0);
    }
    expect(await figures()).toEqual(agree(0));
  });
});
