import { describe, expect, it } from "vitest";
import { apAgeing, paymentsDue, type PayableInvoice } from "../finance/payables";
import { vendorStatement } from "../finance/vendor-statement";
import type { Supplier, UserRole } from "../masters";
import { billWithoutPo, type BillDeps } from "./service-bill";
import {
  duplicateRefProblem,
  invoicedByLine,
  matchInvoice,
  rejectInvoice,
  releaseInvoice,
  runMatch,
  transitionInvoice,
  type InvoiceStatus,
  type SupplierInvoice,
} from "./supplier-invoice";

// E31.6 edge cases: who may reject what and in which order it is refused, that it is final, and that it stops counting.

const AT = "2026-12-20T09:00:00.000Z";
const as = (role: UserRole, name = "Test Finance") => ({ user: { id: `u-${role}`, name, role }, at: AT });
const FIN = as("finance");

const inv = (status: InvoiceStatus, over: Partial<SupplierInvoice> = {}): SupplierInvoice => ({
  id: "i1",
  createdAt: AT,
  updatedAt: AT,
  number: "INV-000001",
  supplierRef: "T-100",
  poId: "po-1",
  supplierId: "sup-1",
  invoiceDate: "2026-12-01",
  dueDate: "2026-12-31",
  status,
  lines: [{ poLineId: "l1", materialId: "mat-1", uom: "m", qty: 60, rate: 10 }],
  history: [{ at: AT, by: "Test Sourcing", text: "Recorded." }],
  ...over,
});
const held = (heldFrom?: InvoiceStatus) => inv("on-hold", { heldFrom, holdReason: "waiting" });
const errorOf = (r: { ok: boolean; error?: string }) => (r.ok ? undefined : r.error);

const NOT_ALLOWED = "Only finance or the founder can do that.";
const IN_BOOKS = "This invoice is approved and in the books; ask the supplier for a credit note.";

describe("E31.6 what can be rejected", () => {
  it.each([
    ["draft", inv("draft")],
    ["matched", inv("matched")],
    ["difference", inv("difference")],
    ["on hold from draft", held("draft")],
    ["on hold from matched", held("matched")],
    ["on hold from difference", held("difference")],
    ["on hold with no origin", held()],
  ])("%s: ends rejected, the hold is cleared, the reason trimmed and one history line added", (_name, invoice) => {
    const r = rejectInvoice(invoice, "  billed twice \n", FIN);
    if (!r.ok) throw new Error(r.error);
    const after = { ...invoice, ...r.patch };
    expect(after).toMatchObject({ status: "rejected", rejectReason: "billed twice" });
    expect([after.heldFrom, after.holdReason]).toEqual([undefined, undefined]);
    expect(after.history).toHaveLength(invoice.history.length + 1);
    expect(after.history[0]).toEqual(invoice.history[0]);
    expect(after.history.at(-1)).toMatchObject({ at: AT, by: "Test Finance", text: expect.stringContaining("billed twice") });
  });

  it("refuses in the order of the spec: right, paid, approved, already rejected, blank reason", () => {
    // Every invoice here also has a blank reason, and the first group also lacks the right.
    for (const i of [inv("paid"), inv("approved"), held("approved"), inv("rejected"), inv("draft")]) {
      expect(errorOf(rejectInvoice(i, " ", as("sourcing")))).toBe(NOT_ALLOWED);
    }
    const blank = [inv("paid"), inv("approved"), held("approved"), inv("rejected"), inv("draft")].map((i) => errorOf(rejectInvoice(i, " \t\n", FIN)));
    expect(blank[1]).toBe(IN_BOOKS);
    expect(blank[2]).toBe(IN_BOOKS);
    expect(blank.every(Boolean)).toBe(true);
    expect(new Set(blank).size).toBe(4); // paid, approved, rejected and blank each have their own sentence
    // A good reason changes nothing for the first four.
    expect([inv("paid"), inv("approved"), held("approved"), inv("rejected")].map((i) => errorOf(rejectInvoice(i, "wrong", FIN)))).toEqual(blank.slice(0, 4));
  });

  it("only finance and the founder may reject", () => {
    const roles: UserRole[] = ["founder", "finance", "sourcing", "designer", "auditor"];
    expect(roles.filter((r) => rejectInvoice(inv("matched"), "wrong", as(r)).ok)).toEqual(["founder", "finance"]);
  });

  it("is final: not matched, approved, held, paid, released or rejected again", () => {
    const gone = inv("rejected", { rejectReason: "wrong" });
    const match = matchInvoice({ lines: [] }, gone);
    const tries = [
      runMatch(gone, match, FIN, { currency: "INR" }),
      ...(["approved", "on-hold", "paid"] as const).map((to) => transitionInvoice(gone, to, FIN, { note: "please" })),
      releaseInvoice(gone, FIN),
      rejectInvoice(gone, "again", FIN),
    ];
    expect(tries.map((t) => t.ok)).toEqual([false, false, false, false, false, false]);
  });
});

describe("E31.6 a rejected invoice stops counting", () => {
  it("only the rejected one leaves the billed quantity; every other status still counts", () => {
    const rest = (["draft", "matched", "difference", "approved", "paid", "on-hold"] as const).map((s, n) => inv(s, { id: `o${n}` }));
    expect(invoicedByLine([inv("rejected"), ...rest])).toEqual({ l1: 360 });
  });

  it("an earlier rejected invoice does not use up what was received", () => {
    const po = { lines: [{ id: "l1", materialId: "mat-1", qty: 100, uom: "m", rate: 10, taxPct: 0, tolerancePct: 0, dueDate: "2026-12-31", receivedQty: 60, invoicedQty: 0 }] } as Parameters<typeof matchInvoice>[0];
    const later = inv("draft", { id: "i2", invoiceDate: "2026-12-05" });
    expect(matchInvoice(po, later, [inv("matched")])).toMatchObject({ status: "difference", difference: 600 });
    expect(matchInvoice(po, later, [inv("rejected")])).toMatchObject({ status: "matched", difference: 0 });
  });

  it("frees the number for an invoice, until a live one takes it, however many were rejected", () => {
    const gone = [inv("rejected"), inv("rejected", { id: "i2", number: "INV-000002" })];
    expect(duplicateRefProblem("sup-1", "t 100", gone)).toBeUndefined();
    const taken = "This supplier invoice number is already recorded.";
    expect(duplicateRefProblem("sup-1", "t 100", [...gone, inv("draft", { id: "i3" })])).toBe(taken);
    expect(duplicateRefProblem("sup-1", "t 100", [inv("draft", { id: "i3" }), ...gone])).toBe(taken);
  });

  it("frees the number for a service bill too, and the bill gets its own INV number", () => {
    const supplier = { id: "sup-1", name: "Test Courier", currency: "INR", paymentTerms: "Net 30 days", status: "active", country: "India", msme: "none" } as unknown as Supplier;
    const bill = (existing: SupplierInvoice[]) => {
      const deps: BillDeps = {
        rules: [],
        materialOf: () => ({ kind: "service", name: "Courier", expenseAccount: "6410", uom: "pcs" }) as never,
        existingInvoices: existing,
        poNumbers: [],
        invoiceNumbers: existing.map((i) => i.number),
        rates: [],
        today: "2026-12-20",
      };
      const input = { companyId: "co-in", supplier, supplierRef: "T/100", billDate: "2026-12-20", dueDate: "2026-12-31", deliverToId: "loc-hq", lines: [{ materialId: "mat-svc", qty: 1, rate: 1000, taxPct: 18 }] };
      return billWithoutPo(input, FIN, deps);
    };
    expect(bill([inv("matched")])).toEqual({ ok: false, error: "This supplier invoice number is already recorded." });
    expect(bill([inv("rejected")])).toMatchObject({ ok: true, invoice: { number: "INV-000002", supplierRef: "T/100", status: "matched" } });
  });

  it("is not due, not aged and not on the supplier's statement, next to an approved one that is", () => {
    const pay = (id: string, status: InvoiceStatus, totalMinor: number): PayableInvoice & { invoiceDate: string } => ({
      id, number: id, supplierId: "sup-1", poId: "po-1", invoiceDate: "2026-11-01", dueDate: "2026-12-01", status, currency: "INR", totalMinor,
    });
    const invoices = [pay("gone", "rejected", 70_000), pay("live", "approved", 5_000)];
    expect(paymentsDue(invoices, [], "2026-12-20").map((i) => i.id)).toEqual(["live"]);
    expect(apAgeing(invoices, [], "2026-12-20")[0]!.totals.total).toBe(5_000);
    const statement = (from: string) => vendorStatement({ invoices, notes: [], runs: [], events: [], supplierId: "sup-1", currency: "INR", from, to: "2026-12-31" });
    expect(statement("2026-10-01")).toMatchObject({ opening: 0, closing: 5_000, rows: [{ reference: "live" }] });
    // Dated before the period, it must not hide in the opening balance either.
    expect(statement("2026-12-01")).toMatchObject({ opening: 5_000, closing: 5_000, rows: [] });
  });
});
