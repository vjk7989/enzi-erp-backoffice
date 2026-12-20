// E13.5 edges: R6 credits in makeRun (ADR-180). Applied credits come along with their invoice; open advances on the PO of a
// chosen invoice are taken in the order the notes are listed while they fit that PO's room; a larger one stays out.
import { describe, expect, it } from "vitest";

import type { PayableInvoice, PayableNote } from "./payables";
import { makeRun, type Payee, type RunData, type RunInput } from "./payment-run";

const ctx = { user: { id: "u1", name: "Finance", role: "finance" as const }, at: "2026-12-19T10:00:00Z" };
const inv = (id: string, over: Partial<PayableInvoice> = {}): PayableInvoice => ({ id, number: `INV-${id}`, supplierId: "s1", poId: "po1", dueDate: "2026-12-30", status: "approved", currency: "EUR", totalMinor: 976500, ...over });
const note = (id: string, over: Partial<PayableNote> = {}): PayableNote => ({ id, number: `DN-${id}`, supplierId: "s1", type: "debit-note", status: "acknowledged", raisedOn: "2026-12-01", currency: "EUR", totalMinor: 25000, ...over });
const adv = (id: string, over: Partial<PayableNote> = {}) => note(id, { number: `ADV-${id}`, type: "advance", poId: "po1", totalMinor: 504450, ...over });
const bank = { accountName: "V", accountNo: "1", swift: "X", verifiedBy: "u9" };
const s1: Payee = { id: "s1", name: "Supplier One", status: "active", bank };
const s2: Payee = { id: "s2", name: "Supplier Two", status: "active", bank };
/** Invoice a (po1, 9,765.00) and b (po2, 1,000.00): b keeps the net above zero when an advance fills a's room exactly. */
const twoPos = [inv("a"), inv("b", { poId: "po2", totalMinor: 100000 })];
const data = (over: Partial<RunData> = {}): RunData => ({ invoices: [inv("a")], notes: [], suppliers: [s1, s2], runs: [], ...over });
const input = (invoiceIds: string[], creditNoteIds: string[] = []): RunInput => ({ companyId: "co-sg", currency: "EUR", payDate: "2026-12-19", items: [{ supplierId: "s1", invoiceIds, creditNoteIds }] });
const run = (invoiceIds: string[], creditNoteIds: string[], d: RunData) => makeRun(input(invoiceIds, creditNoteIds), d, ctx);
const item = (r: ReturnType<typeof run>) => {
  if (!r.ok) throw new Error(r.error);
  return r.patch.items![0]!;
};
const runRef = (status: string, creditNoteIds: string[]) => ({ id: `r-${status}`, number: "PMT-SG-0001", status, items: [{ invoiceIds: ["z"], creditNoteIds }] }) as never;

describe("R6 (2) advance room per PO", () => {
  it("an advance exactly equal to its PO's chosen invoices fits; one cent over stays out", () => {
    const fits = item(run(["a", "b"], [], data({ invoices: twoPos, notes: [adv("x", { totalMinor: 976500 })] })));
    expect(fits.creditNoteIds).toEqual(["x"]);
    expect(fits.amountMinor).toBe(100000);
    const over = item(run(["a", "b"], [], data({ invoices: twoPos, notes: [adv("x", { totalMinor: 976501 })] })));
    expect(over.creditNoteIds).toEqual([]);
    expect(over.amountMinor).toBe(1076500);
  });

  it("the room is the advance's own PO only: invoices of another PO do not widen it", () => {
    // Chosen total is 10,765.00, but po1's room is 9,765.00.
    const r = item(run(["a", "b"], [], data({ invoices: twoPos, notes: [adv("x", { totalMinor: 1000000 })] })));
    expect(r.creditNoteIds).toEqual([]);
  });

  it("two advances that together fill the room exactly are both taken", () => {
    const r = item(run(["a", "b"], [], data({ invoices: twoPos, notes: [adv("x1", { totalMinor: 500000 }), adv("x2", { totalMinor: 476500 })] })));
    expect(r.creditNoteIds).toEqual(["x1", "x2"]);
    expect(r.amountMinor).toBe(100000);
  });

  it("advances are taken in the order the notes are listed: the first that fits uses the room", () => {
    const big = adv("big", { totalMinor: 600000 });
    const small = adv("small", { totalMinor: 400000 });
    expect(item(run(["a"], [], data({ notes: [big, small] }))).creditNoteIds).toEqual(["big"]);
    expect(item(run(["a"], [], data({ notes: [small, big] }))).creditNoteIds).toEqual(["small"]);
  });

  it("a later smaller advance still fits after a larger one is skipped", () => {
    const r = item(run(["a"], [], data({ notes: [adv("huge", { totalMinor: 2000000 }), adv("ok", { totalMinor: 100000 })] })));
    expect(r.creditNoteIds).toEqual(["ok"]);
    expect(r.amountMinor).toBe(876500);
  });
});

describe("R6 (2) which advances are not taken", () => {
  it("an advance of another supplier, even on the same PO id, is not taken", () => {
    expect(item(run(["a"], [], data({ notes: [adv("x", { supplierId: "s2" })] }))).creditNoteIds).toEqual([]);
  });

  it("an advance in another currency is not taken", () => {
    expect(item(run(["a"], [], data({ notes: [adv("x", { currency: "SGD" })] }))).creditNoteIds).toEqual([]);
  });

  it("an advance with no PO is not taken", () => {
    expect(item(run(["a"], [], data({ notes: [adv("x", { poId: undefined })] }))).creditNoteIds).toEqual([]);
  });

  it("a used or refunded advance (mapped to settled) is not taken", () => {
    expect(item(run(["a"], [], data({ notes: [adv("x", { status: "settled" })] }))).creditNoteIds).toEqual([]);
  });

  it.each([["draft"], ["approved"], ["file-generated"], ["paid"]])("an advance held by a %s run is not taken twice", (status) => {
    const r = item(run(["a"], [], data({ notes: [adv("x")], runs: [runRef(status, ["x"])] })));
    expect(r.creditNoteIds).toEqual([]);
    expect(r.amountMinor).toBe(976500);
  });

  it("an advance held only by a cancelled run is free again", () => {
    expect(item(run(["a"], [], data({ notes: [adv("x")], runs: [runRef("cancelled", ["x"])] }))).creditNoteIds).toEqual(["x"]);
  });
});

describe("R6 (1) and (3) applied credits", () => {
  it("a credit applied to a chosen invoice comes along untouched, and nets once", () => {
    const r = item(run(["a"], [], data({ notes: [note("n1", { appliedTo: "a" })] })));
    expect(r.creditNoteIds).toEqual(["n1"]);
    expect(r.amountMinor).toBe(951500);
  });

  it("ticked together with its invoice, it is not doubled", () => {
    const r = item(run(["a"], ["n1"], data({ notes: [note("n1", { appliedTo: "a" })] })));
    expect(r.creditNoteIds).toEqual(["n1"]);
    expect(r.amountMinor).toBe(951500);
  });

  it("ticked without its invoice, it is refused with the exact R6 sentence and no run is made", () => {
    const d = data({ invoices: [inv("a"), inv("b")], notes: [note("n1", { appliedTo: "b" })] });
    expect(run(["a"], ["n1"], d)).toEqual({ ok: false, error: "DN-n1 is applied to INV-b; it is paid with that invoice." });
  });

  it("an advance applied to a chosen invoice comes along once, and a ticked eligible advance is not taken again", () => {
    const applied = item(run(["a"], [], data({ notes: [adv("x", { appliedTo: "a" })] })));
    expect(applied.creditNoteIds).toEqual(["x"]);
    expect(applied.amountMinor).toBe(976500 - 504450);
    const ticked = item(run(["a"], ["x"], data({ notes: [adv("x")] })));
    expect(ticked.creditNoteIds).toEqual(["x"]);
    expect(ticked.amountMinor).toBe(976500 - 504450);
  });

  it("an on-hold invoice is still refused before any credit is looked at", () => {
    const d = data({ invoices: [inv("a", { status: "on-hold" })], notes: [adv("x"), note("n1", { appliedTo: "a" })] });
    expect(run(["a"], [], d)).toEqual({ ok: false, error: "Invoice INV-a is on hold." });
  });
});
