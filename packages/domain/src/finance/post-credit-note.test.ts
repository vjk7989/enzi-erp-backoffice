import { describe, expect, it } from "vitest";
import type { PurchaseOrder } from "../procurement/purchase-order";
import type { ReturnNote } from "../procurement/return-note";
import type { Book } from "./books";
import { validateJournal } from "./journal";
import type { RateRow } from "./money";
import { appliedCreditMinor, isOpenCredit, openCredits, type PayableNote } from "./payables";
import { postDebitNote, type JournalDraft, type PostResult } from "./post-buying";

const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const rates: RateRow[] = [{ from: "SGD", to: "INR", date: "2026-12-19", rate: 62 }, { from: "INR", to: "SGD", date: "2026-12-19", rate: 1 / 62 }];
const env = { rates, books };
const po = { id: "po-in", number: "PO-IN-1", companyId: "co-in", currency: "INR" } as PurchaseOrder;
const cnr = (o: Partial<ReturnNote> = {}): ReturnNote =>
  ({
    id: "cnr1", number: "CNR-000001", type: "credit-note-request", supplierId: "sup-packcraft", poId: "po-in", currency: "INR", fxRate: 1, status: "acknowledged",
    lines: [{ poLineId: "l1", description: "Film", qty: 200, uom: "pcs", rate: 4.2, taxPct: 18 }], ...o,
  }) as ReturnNote;
const credited = cnr({ supplierCredit: { ref: "PC-CN-0077", date: "2026-12-19", amount: 991.2 } });
const run = (note: ReturnNote): PostResult => postDebitNote({ ...env, note, po, date: "2026-12-19", garmentIds: new Set() });
const lines = (d: JournalDraft) => d.lines.map((l) => [l.account, l.debit, l.credit]);

describe("postDebitNote on a credited credit note request", () => {
  it("posts the IN pair and the SG pair (S$15.99)", () => {
    const r = run(credited);
    if ("refusal" in r) throw new Error(r.refusal);
    expect(r.drafts.map((d) => d.source.key)).toEqual(["debit-note:cnr1:in", "debit-note:cnr1:sg"]);
    expect(lines(r.drafts[0]!)).toEqual([["2500", 99120, 0], ["5100", 0, 84000], ["1400", 0, 15120]]);
    expect(lines(r.drafts[1]!)).toEqual([["2000", 1599, 0], ["1250", 0, 1599]]);
    for (const d of r.drafts) expect(validateJournal(d, books.find((b) => b.companyId === d.companyId)!)).toBeUndefined();
  });
  it("an uncredited CNR is still refused, with the same sentence", () => {
    expect(run(cnr())).toEqual({ refusal: "A credit note request does not post; the supplier's credit note does." });
  });
  it("a raised credited note is still not acknowledged", () => {
    expect(run({ ...credited, status: "raised" })).toEqual({ refusal: "The note is not acknowledged yet." });
  });
});

const pn = (o: Partial<PayableNote>): PayableNote => ({ id: "n", number: "N", supplierId: "s", type: "debit-note", status: "acknowledged", raisedOn: "2026-12-01", currency: "INR", totalMinor: 100, ...o });

describe("isOpenCredit", () => {
  it("DN acknowledged true; uncredited CNR false; credited CNR true; GRT false", () => {
    expect(isOpenCredit(pn({}))).toBe(true);
    expect(isOpenCredit(pn({ type: "credit-note-request" }))).toBe(false);
    expect(isOpenCredit(pn({ type: "credit-note-request", credited: true }))).toBe(true);
    expect(isOpenCredit(pn({ type: "goods-return", credited: true }))).toBe(false);
  });
  it("raised and settled notes are not open; an open advance is", () => {
    expect(isOpenCredit(pn({ status: "raised" }))).toBe(false);
    expect(isOpenCredit(pn({ type: "credit-note-request", credited: true, status: "settled" }))).toBe(false);
    expect(isOpenCredit(pn({ type: "advance" }))).toBe(true);
  });
});

describe("applied credits", () => {
  it("openCredits leaves out applied ones; appliedCreditMinor sums per invoice", () => {
    const notes = [pn({ id: "a" }), pn({ id: "b", appliedTo: "inv1", totalMinor: 300 }), pn({ id: "c", appliedTo: "inv1", totalMinor: 50 }), pn({ id: "d", appliedTo: "inv2", totalMinor: 7 })];
    expect(openCredits(notes, []).map((n) => n.id)).toEqual(["a"]);
    expect(appliedCreditMinor("inv1", notes)).toBe(350);
    expect(appliedCreditMinor("none", notes)).toBe(0);
  });
});
