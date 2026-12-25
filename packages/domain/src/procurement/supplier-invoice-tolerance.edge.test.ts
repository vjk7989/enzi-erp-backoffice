import { describe, expect, it } from "vitest";
import { localToday } from "../dates";
import type { Supplier } from "../masters";
import type { PoLine, PurchaseOrder } from "./purchase-order";
import { billWithoutPo, type BillDeps, type BillInput } from "./service-bill";
import {
  INVOICE_STATUSES,
  duplicateRefProblem,
  invoiceTolerated,
  lineCause,
  matchInvoice,
  refKey,
  runMatch,
  toleranceBand,
  type InvoiceLine,
  type SupplierInvoice,
} from "./supplier-invoice";

// E13.1 edge cases: R1 tolerance band edges (ADR-176) and R2 duplicate numbers (ADR-177).

const today = localToday();
const AT = `${today}T10:00:00.000Z`;
const pl = (id: string, over: Partial<PoLine> = {}): PoLine => ({
  id,
  materialId: "mat-1",
  qty: 1,
  uom: "m",
  rate: 1000,
  taxPct: 0,
  tolerancePct: 0,
  dueDate: today,
  receivedQty: 1,
  invoicedQty: 0,
  ...over,
});
const il = (poLineId: string, qty: number, rate: number): InvoiceLine => ({ poLineId, materialId: "mat-1", uom: "m", qty, rate });
const inv = (lines: InvoiceLine[], over: Partial<SupplierInvoice> = {}): SupplierInvoice => ({
  id: "inv-x",
  createdAt: AT,
  updatedAt: AT,
  number: "INV-000099",
  supplierRef: "T-1",
  poId: "po-x",
  supplierId: "sup-test",
  invoiceDate: today,
  dueDate: today,
  status: "draft",
  lines,
  history: [{ at: AT, by: "Test Sourcing", text: "Test Sourcing recorded the invoice." }] as SupplierInvoice["history"],
  ...over,
});
const FIN = { user: { id: "u-fin", name: "Test Finance", role: "finance" as const }, at: AT };

/** One-line order (tax 0 unless given) billed `qty × rate`; returns the match and the runMatch patch. */
function one(poRate: number, rate: number, opts: { qty?: number; received?: number; taxPct?: number; currency?: string } = {}) {
  const line = pl("l1", { rate: poRate, qty: opts.received ?? opts.qty ?? 1, receivedQty: opts.received ?? opts.qty ?? 1, taxPct: opts.taxPct ?? 0 });
  const invoice = inv([il("l1", opts.qty ?? 1, rate)]);
  const match = matchInvoice({ lines: [line] } as Pick<PurchaseOrder, "lines">, invoice);
  const r = runMatch(invoice, match, FIN, opts.currency === undefined ? undefined : { currency: opts.currency });
  if (!r.ok) throw new Error(r.error);
  return { match, patch: r.patch };
}

describe("R1 tolerance band edges (ADR-176)", () => {
  it("percent band: a difference equal to the band is matched, one paisa more is a difference", () => {
    // billed 2,000.00 → 0.5 % = ₹10.00 (below the ₹500 cap)
    const at = one(1990, 2000, { currency: "INR" });
    expect(at.match.differenceInclTax).toBe(10);
    expect(at.patch.status).toBe("matched");
    expect(at.patch.resolution).toBe("Within the invoice tolerance: ₹10.00 of ₹10.00 allowed.");
    // billed 2,000.01 → band still ₹10.00, difference ₹10.01
    expect(one(1990, 2000.01, { currency: "INR" }).patch.status).toBe("difference");
  });

  it("percent band on under-billing: −₹10.00 is matched, −₹10.01 is a difference", () => {
    expect(one(2010, 2000, { currency: "INR" }).patch.status).toBe("matched");
    expect(one(2010, 1999.99, { currency: "INR" }).patch.status).toBe("difference");
  });

  it("absolute cap: ₹500.00 over is matched, ₹500.01 over is a difference although 0.5 % is larger", () => {
    const at = one(100000, 100500, { currency: "INR" });
    expect(at.patch.status).toBe("matched");
    expect(at.patch.resolution).toBe("Within the invoice tolerance: ₹500.00 of ₹500.00 allowed.");
    expect(one(100000, 100500.01, { currency: "INR" }).patch.status).toBe("difference");
  });

  it("the band is the smaller of the percent and the amount, per currency", () => {
    expect(toleranceBand(1000, "INR")).toBe(5);
    expect(toleranceBand(100000, "INR")).toBe(500);
    expect(toleranceBand(1_000_000, "INR")).toBe(500);
    expect(toleranceBand(1000, "USD")).toBe(5);
    expect(toleranceBand(5000, "USD")).toBe(6);
    expect(toleranceBand(5000, "SGD")).toBe(8);
    expect(toleranceBand(100000, "CNY")).toBe(40);
    expect(toleranceBand(0, "INR")).toBe(0);
  });

  it("a currency with no band needs an exact match, and an exact match records no resolution", () => {
    expect(toleranceBand(1_000_000, "JPY")).toBe(0);
    expect(toleranceBand(1_000_000, "")).toBe(0);
    expect(one(1000, 1000.01, { currency: "JPY" }).patch.status).toBe("difference");
    const exact = one(1000, 1000, { currency: "JPY" });
    expect(exact.patch.status).toBe("matched");
    expect(exact.patch.resolution).toBeUndefined();
  });

  it("quantity over-billing is never tolerated, even when the value is inside the band", () => {
    // received 3,000 at ₹4.20 (18 %), billed 3,001: ₹4.96 with tax, band ≈ ₹63
    const { match, patch } = one(4.2, 4.2, { qty: 3001, received: 3000, taxPct: 18, currency: "INR" });
    expect(match.status).toBe("difference");
    expect(Math.abs(match.differenceInclTax)).toBeLessThan(10);
    expect(invoiceTolerated(match, "INR")).toBe(false);
    expect(patch.status).toBe("difference");
    expect(patch.resolution).toBeUndefined();
  });

  it("invoiceTolerated is false for a match that already agrees", () => {
    expect(invoiceTolerated(one(1000, 1000).match, "INR")).toBe(false);
  });
});

describe("R1 multi-line invoices", () => {
  const order = { lines: [pl("a", { qty: 10, receivedQty: 10, rate: 100 }), pl("b", { qty: 10, receivedQty: 10, rate: 100 })] } as Pick<PurchaseOrder, "lines">;
  const go = (lines: InvoiceLine[]) => {
    const invoice = inv(lines);
    const match = matchInvoice(order, invoice);
    const r = runMatch(invoice, match, FIN, { currency: "INR" });
    if (!r.ok) throw new Error(r.error);
    return { match, patch: r.patch };
  };

  it("one line off by a small rate and one exact line is matched within the band of the whole bill", () => {
    // billed 1,002 + 1,000 = 2,002 → band ₹10.01; difference ₹2.00
    expect(go([il("a", 10, 100.2), il("b", 10, 100)]).patch.status).toBe("matched");
  });

  it("one line outside the band makes the whole invoice a difference", () => {
    // line a +₹2, line b +₹20; billed 2,022 → band ₹10.11
    const { match, patch } = go([il("a", 10, 100.2), il("b", 10, 102)]);
    expect(match.differenceInclTax).toBe(22);
    expect(patch.status).toBe("difference");
  });

  it("an over-billed quantity on one line blocks tolerance though the other line is exact", () => {
    const { match, patch } = go([il("a", 11, 100), il("b", 9, 100)]);
    expect(match.lines.map((l) => lineCause(l))).toEqual(["Billed more than delivered", undefined]);
    expect(patch.status).toBe("difference");
  });

  it("lines that offset to a net zero difference are matched within tolerance", () => {
    const { match, patch } = go([il("a", 10, 101), il("b", 10, 99)]);
    expect(match.status).toBe("difference");
    expect(patch.status).toBe("matched");
    expect(patch.resolution).toBe("Within the invoice tolerance: ₹0.00 of ₹10.00 allowed.");
  });
});

describe("runMatch with and without opts", () => {
  it("without opts an under-billed invoice stays a difference with today's sentence and no resolution", () => {
    const { patch } = one(2010, 2000);
    expect(patch.status).toBe("difference");
    expect(patch.resolution).toBeUndefined();
    expect(patch.history?.at(-1)?.text).toBe("Test Finance matched the invoice: it differs from the order and the delivery.");
  });

  it("with opts the same under-billing is matched, keeps earlier history and adds one line", () => {
    const { patch } = one(2010, 2000, { currency: "INR" });
    expect(patch.status).toBe("matched");
    expect(patch.history).toHaveLength(2);
    expect(patch.history?.[0]?.text).toBe("Test Sourcing recorded the invoice.");
    expect(patch.history?.[1]?.text).toBe("Test Finance matched the invoice within tolerance: it differs by ₹10.00, ₹10.00 is allowed.");
  });

  it("a tolerable difference is still refused for a non-draft invoice and for a role that cannot match", () => {
    const line = pl("l1", { rate: 1990 });
    const draft = inv([il("l1", 1, 2000)]);
    const match = matchInvoice({ lines: [line] }, draft);
    expect(runMatch({ ...draft, status: "difference" }, match, FIN, { currency: "INR" })).toEqual({ ok: false, error: "Only a draft invoice is matched." });
    const designer = { user: { id: "u-d", name: "Test Designer", role: "designer" as const }, at: AT };
    expect(runMatch(draft, match, designer as never, { currency: "INR" })).toEqual({ ok: false, error: "Only sourcing, finance or the founder can match an invoice." });
  });
});

describe("lineCause", () => {
  it("quantity over wins when the rate also differs", () => {
    expect(lineCause({ invoicedQty: 5, payableQty: 4, invoicedRate: 2, poRate: 1 })).toBe("Billed more than delivered");
  });
  it("billing less quantity at the order rate has no cause, and zero payable with zero billed has none", () => {
    expect(lineCause({ invoicedQty: 3, payableQty: 4, invoicedRate: 1, poRate: 1 })).toBeUndefined();
    expect(lineCause({ invoicedQty: 0, payableQty: 0, invoicedRate: 0, poRate: 0 })).toBeUndefined();
  });
});

describe("R2 refKey and duplicateRefProblem (ADR-177)", () => {
  const DUP = "This supplier invoice number is already recorded.";

  it("refKey: empty and separators only give an empty key; case and unicode spaces are ignored", () => {
    expect(refKey("")).toBe("");
    expect(refKey(" -/._ ")).toBe("");
    expect(refKey("pC-0932")).toBe("pc0932");
    expect(refKey("PC\u00a00932")).toBe("pc0932");
    expect(refKey("PC\t0932\u2003")).toBe("pc0932");
  });

  it("refKey keeps characters the rule does not list, so near numbers are not duplicates", () => {
    const existing = [{ supplierId: "sup-pack", supplierRef: "PC-0932" }];
    for (const ref of ["PC#0932", "PC-09320", "PC-093", "PC-0932A"]) expect(duplicateRefProblem("sup-pack", ref, existing)).toBeUndefined();
    expect(duplicateRefProblem("sup-pack", "PC-0932", [])).toBeUndefined();
  });

  // A rejected invoice frees its number (E31.6).
  it.each(INVOICE_STATUSES.filter((s) => s !== "rejected"))("refuses a look-alike of a %s invoice of the same supplier", (status) => {
    const existing = [inv([il("l1", 1, 1)], { supplierId: "sup-pack", supplierRef: "PC-0932", status })];
    expect(duplicateRefProblem("sup-pack", "pc 0932", existing)).toBe(DUP);
    expect(duplicateRefProblem("sup-other", "pc 0932", existing)).toBeUndefined();
  });

  it("an existing number stored with separators is matched by a bare one", () => {
    expect(duplicateRefProblem("sup-pack", "pc0932", [{ supplierId: "sup-pack", supplierRef: " PC/09.32 " }])).toBe(DUP);
  });
});

describe("R2 the bill without a PO refuses the same keys", () => {
  const SUP = { id: "sup-pack", name: "Test Packaging", currency: "INR", paymentTerms: "Net 30 days", status: "active", country: "India", msme: "none" } as unknown as Supplier;
  const SHREE = { ...SUP, id: "sup-shree", name: "Test Weaving" } as Supplier;
  const deps = (existing: BillDeps["existingInvoices"]): BillDeps => ({
    rules: [],
    materialOf: () => ({ kind: "service", name: "Courier", expenseAccount: "6410", uom: "pcs" }) as never,
    existingInvoices: existing,
    poNumbers: [],
    invoiceNumbers: [],
    rates: [],
    today,
  });
  const input = (supplier: Supplier, supplierRef: string): BillInput => ({
    companyId: "co-in",
    supplier,
    supplierRef,
    billDate: today,
    dueDate: today,
    deliverToId: "loc-hq",
    lines: [{ materialId: "mat-svc", qty: 1, rate: 1000, taxPct: 18 }],
  });
  const ctx = { user: { id: "u-s", name: "Test Sourcing", role: "sourcing" as const }, at: AT };
  const existing = [{ supplierId: "sup-pack", supplierRef: "PC-0932" }];

  it.each(["pc 0932", "PC/0932", " PC.0932 ", "pc_0932"])("refuses %j for the same supplier", (ref) => {
    expect(billWithoutPo(input(SUP, ref), ctx, deps(existing))).toEqual({ ok: false, error: "This supplier invoice number is already recorded." });
  });

  it("saves PC-0933, and PC-0932 for another supplier", () => {
    expect(billWithoutPo(input(SUP, "PC-0933"), ctx, deps(existing)).ok).toBe(true);
    expect(billWithoutPo(input(SHREE, "PC-0932"), ctx, deps(existing)).ok).toBe(true);
  });
});
