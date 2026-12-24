import { describe, expect, it } from "vitest";

import { openForeignPayables, revaluationDraft, revalue, type DatedRun } from "./fx-revaluation";
import type { Journal } from "./journal";
import type { RateRow } from "./money";
import type { PayableInvoice, PayableNote } from "./payables";

const D = "2026-12-31";
const rates = (rate: number): RateRow[] => [{ from: "EUR", to: "SGD", date: "2026-12-30", rate }];
const invoice = (id: string, over: Partial<PayableInvoice> = {}): PayableInvoice => ({
  id, number: id.toUpperCase(), supplierId: "sup", poId: "po", dueDate: D, status: "approved", currency: "EUR", totalMinor: 100_000, ...over,
});
const note = (id: string, over: Partial<PayableNote> = {}): PayableNote => ({
  id, number: id.toUpperCase(), supplierId: "sup", type: "debit-note", status: "acknowledged", raisedOn: D, currency: "EUR", totalMinor: 10_000, ...over,
});
const booked: Record<string, number> = {};
const open = (a: Partial<Parameters<typeof openForeignPayables>[0]>) =>
  openForeignPayables({ invoices: [], jobberBills: [], notes: [], runs: [], creditEvents: [], booked: (_, id) => booked[id] ?? 144_000, asOf: D, ...a });
const run = (invoiceId: string, paidOn: string): DatedRun => ({ status: "paid", paidOn, items: [{ invoiceIds: [invoiceId], creditNoteIds: [] }] });
const figures = (rate: number, items = open({ invoices: [invoice("a")] }), posted: Journal[] = []) => {
  const r = revalue({ items, posted, rates: rates(rate), asOf: D });
  if (!r.ok) throw new Error(r.error);
  return r.currencies;
};
const lines = (rate: number) => revaluationDraft({ periodId: "p", date: D, n: 1, currencies: figures(rate) })?.lines.map((l) => [l.account, l.debit, l.credit, l.fx]);

describe("revalue", () => {
  const fx = { currency: "EUR", amount: 0 };
  it("debits 6900 when we owe more and credits 4900 when we owe less", () => {
    expect(lines(1.46)).toEqual([["6900", 2000, 0, fx], ["2000", 0, 2000, fx]]);
    expect(lines(1.42)).toEqual([["2000", 2000, 0, fx], ["4900", 0, 2000, fx]]);
    expect(lines(1.44)).toBeUndefined();
    expect(figures(1.46)[0]).toMatchObject({ rate: 1.46, rateDate: "2026-12-30", valueMinor: 146_000, toPostMinor: 2000 });
  });

  it("takes off what earlier runs posted", () => {
    const posted = [{ lines: [{ account: "6900", debit: 2000, credit: 0, fx: { currency: "EUR", amount: 0 } }, { account: "2000", debit: 0, credit: 2000, fx: { currency: "EUR", amount: 0 } }] }] as unknown as Journal[];
    expect(figures(1.46, undefined, posted)[0]).toMatchObject({ postedMinor: 2000, toPostMinor: 0 });
    expect(figures(1.46, [], posted)[0]).toMatchObject({ differenceMinor: 0, toPostMinor: -2000 });
  });

  it("names the pair when there is no rate on or before the date", () => {
    expect(revalue({ items: open({ invoices: [invoice("a")] }), posted: [], rates: [], asOf: D })).toEqual({ ok: false, error: `Add the EUR→SGD rate for ${D}.` });
  });
});

describe("openForeignPayables", () => {
  const ids = (a: Parameters<typeof open>[0]) => open(a).map((i) => i.id);

  it("leaves out what was paid by the date, keeps what was paid after it", () => {
    const paid = invoice("a", { status: "paid" });
    expect(ids({ invoices: [paid], runs: [run("a", D)] })).toEqual([]);
    expect(ids({ invoices: [paid], runs: [run("a", "2027-01-01")] })).toEqual(["a"]);
    expect(ids({ invoices: [paid] })).toEqual([]);
    expect(ids({ invoices: [paid], creditEvents: [{ kind: "settlement", subjectId: "a", creditIds: [], date: "2027-01-01" }] })).toEqual(["a"]);
  });

  it("leaves out advances, goods returns, SGD items and what is not booked by the date", () => {
    expect(
      ids({
        invoices: [invoice("sgd", { currency: "SGD" }), invoice("late")],
        notes: [note("adv", { type: "advance" }), note("goods", { type: "goods-return" }), note("req", { type: "credit-note-request" })],
        booked: (_, id) => (id === "late" ? undefined : -14_400),
      }),
    ).toEqual([]);
  });

  it("lowers the amount for a debit note until a refund or settlement covers it", () => {
    booked["dn"] = -14_400;
    const items = open({ invoices: [invoice("a")], notes: [note("dn")] });
    expect(figures(1.46, items)[0]).toMatchObject({ foreignMinor: 90_000, bookedMinor: 129_600, toPostMinor: 1800 });
    expect(ids({ notes: [note("dn", { status: "settled" })], creditEvents: [{ kind: "refund", subjectId: "dn", creditIds: ["dn"], date: D }] })).toEqual([]);
    expect(ids({ notes: [note("dn", { status: "settled" })], creditEvents: [{ kind: "settlement", subjectId: "a", creditIds: ["dn"], date: "2027-01-02" }] })).toEqual(["dn"]);
  });
});
