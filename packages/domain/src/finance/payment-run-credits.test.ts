import { describe, expect, it } from "vitest";

import { makeRun, type Payee, type RunData } from "./payment-run";
import type { PayableInvoice, PayableNote } from "./payables";

const ctx = { user: { id: "u1", name: "Farah", role: "finance" as const }, at: "2026-12-19T10:00:00Z" };
const inv = (id: string, over: Partial<PayableInvoice> = {}): PayableInvoice => ({ id, number: `INV-${id}`, supplierId: "s1", poId: "po1", dueDate: "2026-12-30", status: "approved", currency: "EUR", totalMinor: 976500, ...over });
const note = (id: string, over: Partial<PayableNote> = {}): PayableNote => ({ id, number: `DN-${id}`, supplierId: "s1", type: "debit-note", status: "acknowledged", raisedOn: "2026-12-01", currency: "EUR", totalMinor: 25000, ...over });
const adv = (id: string, over: Partial<PayableNote> = {}) => note(id, { number: `ADV-${id}`, type: "advance", poId: "po1", totalMinor: 504450, ...over });
const sup: Payee = { id: "s1", name: "Valbiella", status: "active", bank: { accountName: "V", accountNo: "1", swift: "X", verifiedBy: "u9" } };
const data = (over: Partial<RunData> = {}): RunData => ({ invoices: [inv("a")], notes: [], suppliers: [sup], runs: [], ...over });
const run = (invoiceIds: string[], creditNoteIds: string[], d: RunData) => makeRun({ companyId: "co-sg", currency: "EUR", payDate: "2026-12-19", items: [{ supplierId: "s1", invoiceIds, creditNoteIds }] }, d, ctx);
const item = (r: ReturnType<typeof run>) => (r.ok ? r.patch.items![0]! : (() => { throw new Error(r.error); })());

describe("R6 credits in makeRun", () => {
  it("takes the advance of the chosen invoice's order and nets 4,720.50", () => {
    const it = item(run(["a"], [], data({ notes: [adv("adv1")] })));
    expect(it.creditNoteIds).toEqual(["adv1"]);
    expect(it.amountMinor).toBe(976500 - 504450);
  });
  it("a larger advance stays out; an advance of another order is not taken", () => {
    expect(item(run(["a"], [], data({ notes: [adv("adv1", { totalMinor: 976501 })] }))).creditNoteIds).toEqual([]);
    expect(item(run(["a"], [], data({ notes: [adv("adv1", { poId: "po2" })] }))).creditNoteIds).toEqual([]);
  });
  it("two advances share the room of the order's invoices; used, applied or foreign-currency ones are skipped", () => {
    const d = data({ notes: [adv("x1", { totalMinor: 600000 }), adv("x2", { totalMinor: 600000 }), adv("x3", { status: "settled", totalMinor: 1 }), adv("x4", { currency: "USD", totalMinor: 1 }), adv("x5", { appliedTo: "a", totalMinor: 1 })] });
    expect(item(run(["a"], [], d)).creditNoteIds).toEqual(["x5", "x1"]);
  });
  it("a credit applied to a chosen invoice comes along once, even when ticked", () => {
    const d = data({ notes: [note("n1", { appliedTo: "a" })] });
    expect(item(run(["a"], [], d)).creditNoteIds).toEqual(["n1"]);
    expect(item(run(["a"], ["n1"], d)).creditNoteIds).toEqual(["n1"]);
    expect(item(run(["a"], [], d)).amountMinor).toBe(951500);
  });
  it("a credit applied to an invoice that is not chosen is refused when ticked, and left out otherwise", () => {
    const d = data({ invoices: [inv("a"), inv("b")], notes: [note("n1", { appliedTo: "b" })] });
    const r = run(["a"], ["n1"], d);
    expect(r).toEqual({ ok: false, error: "DN-n1 is applied to INV-b; it is paid with that invoice." });
    expect(item(run(["a"], [], d)).creditNoteIds).toEqual([]);
  });
  it("a credit held by a live run is not added again; an on-hold invoice is still refused", () => {
    const held = { id: "r", number: "PMT-SG-0001", status: "draft", items: [{ invoiceIds: ["z"], creditNoteIds: ["n1"] }] } as never;
    expect(item(run(["a"], [], data({ notes: [note("n1", { appliedTo: "a" })], runs: [held] }))).creditNoteIds).toEqual([]);
    expect(run(["a"], [], data({ invoices: [inv("a", { status: "on-hold" })] }))).toEqual({ ok: false, error: "Invoice INV-a is on hold." });
  });
  it("an advance equal to the invoices nets to nothing and is refused", () => {
    expect(run(["a"], [], data({ notes: [adv("adv1", { totalMinor: 976500 })] }))).toEqual({ ok: false, error: "Valbiella nets to 0.00 EUR; nothing to pay." });
  });
});
