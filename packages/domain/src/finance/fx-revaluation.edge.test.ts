import { describe, expect, it } from "vitest";

import { openForeignPayables, revaluationDraft, revalue, type DatedRun, type OpenPayable } from "./fx-revaluation";
import type { Journal } from "./journal";
import type { RateRow } from "./money";
import type { PayableInvoice, PayableNote } from "./payables";

// E24.6, R5 and R6: which documents are revalued at D, and by how much.
const D = "2026-12-31";
const NEXT = "2027-01-01";
const PERIOD = "co-sg-2026-09";

const invoice = (id: string, over: Partial<PayableInvoice> = {}): PayableInvoice => ({
  id, number: id.toUpperCase(), supplierId: "sup", poId: "po", dueDate: D, status: "approved", currency: "EUR", totalMinor: 100_000, ...over,
});
const note = (id: string, over: Partial<PayableNote> = {}): PayableNote => ({
  id, number: id.toUpperCase(), supplierId: "sup", type: "debit-note", status: "acknowledged", raisedOn: D, currency: "EUR", totalMinor: 10_000, ...over,
});
type Input = Parameters<typeof openForeignPayables>[0];
const open = (a: Partial<Input>) => openForeignPayables({ invoices: [], jobberBills: [], notes: [], runs: [], creditEvents: [], booked: () => 1, asOf: D, ...a });
const ids = (a: Partial<Input>) => open(a).map((i) => i.id);

const item = (currency: string, foreignMinor: number, bookedMinor: number, id = `${currency}${foreignMinor}`): OpenPayable => ({
  type: foreignMinor < 0 ? "debit-note" : "supplier-invoice", id, number: id, supplierId: "sup", currency, foreignMinor, bookedMinor,
});
const rate = (from: string, value: number, date = D, to = "SGD"): RateRow => ({ from, to, date, rate: value });
const work = (items: OpenPayable[], rates: RateRow[], posted: Journal[] = []) => {
  const r = revalue({ items, rates, posted, asOf: D });
  if (!r.ok) throw new Error(r.error);
  return r;
};
const draftOf = (r: ReturnType<typeof work>, n = 1) => revaluationDraft({ periodId: PERIOD, date: D, n, currencies: r.currencies });
const lines = (r: ReturnType<typeof work>) => draftOf(r)?.lines.map((l) => [l.account, l.debit, l.credit, l.fx?.currency]);
const asJournal = (r: ReturnType<typeof work>, n = 1) => draftOf(r, n) as unknown as Journal;

/** Every number in `x`, at any depth, that is -0. */
const negativeZeros = (x: unknown, path = ""): string[] =>
  typeof x === "number" ? (Object.is(x, -0) ? [path] : []) : x && typeof x === "object" ? Object.entries(x).flatMap(([k, v]) => negativeZeros(v, `${path}.${k}`)) : [];

describe("openForeignPayables (edges)", () => {
  it("takes a refund or settlement dated D as settled and one dated D + 1 as open, for the invoice and its credit", () => {
    const docs = { invoices: [invoice("a", { status: "paid" })], notes: [note("dn", { status: "settled" })] };
    const settledOn = (date: string) => ids({ ...docs, creditEvents: [{ kind: "settlement", subjectId: "a", creditIds: ["dn"], date }] });
    expect(settledOn(D)).toEqual([]);
    expect(settledOn(NEXT)).toEqual(["a", "dn"]);
    const refundedOn = (date: string) => ids({ notes: docs.notes, creditEvents: [{ kind: "refund", subjectId: "dn", creditIds: ["dn"], date }] });
    expect(refundedOn(D)).toEqual([]);
    expect(refundedOn(NEXT)).toEqual(["dn"]);
  });

  it("only a paid run settles: a run not paid yet leaves the invoice, bill and note open", () => {
    const docs = { invoices: [invoice("a")], jobberBills: [invoice("jb", { currency: "INR" })], notes: [note("dn")] };
    const runs = (status: DatedRun["status"], paidOn?: string): DatedRun[] => [{ status, paidOn, items: [{ invoiceIds: ["a", "jb"], creditNoteIds: ["dn"] }] }];
    for (const status of ["draft", "approved", "file-generated", "cancelled"] as const) expect(ids({ ...docs, runs: runs(status) })).toEqual(["a", "jb", "dn"]);
    expect(ids({ ...docs, runs: runs("paid", D) })).toEqual([]);
    expect(ids({ ...docs, runs: runs("paid", NEXT) })).toEqual(["a", "jb", "dn"]);
  });

  it("leaves out advances, goods returns, uncredited requests and SGD even when booked; a credited request is negative", () => {
    const items = open({
      invoices: [invoice("sgd", { currency: "SGD" })],
      notes: [
        note("adv", { type: "advance" }), note("goods", { type: "goods-return" }), note("asked", { type: "credit-note-request" }),
        note("sgd-dn", { currency: "SGD" }), note("credited", { type: "credit-note-request", credited: true }),
      ],
    });
    expect(items.map((i) => [i.id, i.type, i.foreignMinor])).toEqual([["credited", "debit-note", -10_000]]);
  });

  it("leaves out an invoice that TDS takes in full, and gives nothing for no documents", () => {
    expect(ids({ invoices: [invoice("all-tds", { totalMinor: 0, grossMinor: 5000, tdsMinor: 5000 })], booked: () => 0 })).toEqual([]);
    expect(open({})).toEqual([]);
    const none = work([], []);
    expect(none).toEqual({ ok: true, currencies: [], items: [] });
    expect(draftOf(none)).toBeUndefined();
  });
});

describe("revalue (edges)", () => {
  it.each([
    // currency, rate, foreign, value: a half cent goes away from zero, on both signs.
    ["USD", 1.345, 100, 135],
    ["USD", 1.3449, 100, 134],
    ["EUR", 1.35, 50, 68],
    ["INR", 0.0165, 100, 2],
    ["INR", 0.0149, 100, 1],
  ])("%s at %d: %d is worth %d cents, and a credit of the same size cancels it", (currency, value, foreign, cents) => {
    const r = work([item(currency, foreign, 0), item(currency, -foreign, 0)], [rate(currency, value)]);
    expect(r.items.map((i) => i.valueMinor)).toEqual([cents, -cents]);
    expect(draftOf(r)).toBeUndefined();
  });

  it("turns the sides round when the debit note is larger than its invoice", () => {
    const items = [item("EUR", 100_000, 144_000), item("EUR", -150_000, -216_000)];
    const up = work(items, [rate("EUR", 1.46)]);
    expect(up.currencies[0]).toMatchObject({ foreignMinor: -50_000, bookedMinor: -72_000, valueMinor: -73_000, toPostMinor: -1000 });
    expect(lines(up)).toEqual([["2000", 1000, 0, "EUR"], ["4900", 0, 1000, "EUR"]]);
    expect(lines(work(items, [rate("EUR", 1.42)]))).toEqual([["6900", 1000, 0, "EUR"], ["2000", 0, 1000, "EUR"]]);
  });

  it("keeps each currency's loss and gain apart in one balanced journal", () => {
    const r = work([item("USD", 10_000, 13_400), item("EUR", 10_000, 14_400), item("INR", 620_000, 10_000)], [rate("USD", 1.3), rate("EUR", 1.48), rate("SGD", 62, D, "INR")]);
    expect(lines(r)).toEqual([
      ["6900", 400, 0, "EUR"], ["2000", 0, 400, "EUR"],
      ["2000", 400, 0, "USD"], ["4900", 0, 400, "USD"],
    ]);
    const d = draftOf(r)!;
    expect(d.lines.reduce((s, l) => s + l.debit - l.credit, 0)).toBe(0);
    expect(d.lines.every((l) => l.fx?.amount === 0)).toBe(true);
  });

  it("uses the latest rate on or before D with its own date, never a later one, and names the pair that has none", () => {
    const usd = [item("USD", 10_000, 13_400)];
    const older = [rate("USD", 1.3, "2026-11-01"), rate("USD", 1.36, "2026-12-08"), rate("USD", 9, NEXT)];
    expect(work(usd, older).currencies[0]).toMatchObject({ rate: 1.36, rateDate: "2026-12-08", valueMinor: 13_600 });
    expect(work(usd, [...older, rate("USD", 1.37, D)]).currencies[0]).toMatchObject({ rate: 1.37, rateDate: D });
    expect(work([item("INR", 620_000, 1)], [rate("SGD", 62, "2026-12-08", "INR")]).currencies[0]).toMatchObject({ rateDate: "2026-12-08", valueMinor: 10_000 });
    expect(revalue({ items: [...usd, item("INR", 1, 1)], posted: [], rates: [rate("USD", 1.3), rate("INR", 0.016, NEXT)], asOf: D })).toEqual({ ok: false, error: `Add the INR→SGD rate for ${D}.` });
  });

  it("adds up several earlier runs per currency and posts only what is left, down as well as up", () => {
    const items = [item("EUR", 100_000, 144_000), item("USD", 10_000, 13_400)];
    const first = work(items, [rate("EUR", 1.46), rate("USD", 1.34)]);
    const second = work(items, [rate("EUR", 1.45), rate("USD", 1.36)], [asJournal(first)]);
    expect(lines(second)).toEqual([["2000", 1000, 0, "EUR"], ["4900", 0, 1000, "EUR"], ["6900", 200, 0, "USD"], ["2000", 0, 200, "USD"]]);
    expect(draftOf(second, 2)!.source.key).toBe(`fx-revaluation:${PERIOD}:2`);
    const third = work(items, [rate("EUR", 1.45), rate("USD", 1.36)], [asJournal(first), asJournal(second, 2)]);
    expect(third.currencies.map((c) => [c.postedMinor, c.toPostMinor])).toEqual([[1000, 0], [200, 0]]);
    expect(draftOf(third, 3)).toBeUndefined();
  });

  it("never gives -0", () => {
    const zeroNote = open({ notes: [note("zero", { totalMinor: 0 })], booked: () => -5 });
    expect(zeroNote).toHaveLength(1);
    const tiny = work([...zeroNote, item("INR", -10, 0), item("USD", 100, 134), item("USD", -100, -134)], [rate("EUR", 1.4), rate("INR", 0.016), rate("USD", 1.34)]);
    expect(negativeZeros({ zeroNote, tiny, draft: draftOf(tiny) })).toEqual([]);
  });
});
