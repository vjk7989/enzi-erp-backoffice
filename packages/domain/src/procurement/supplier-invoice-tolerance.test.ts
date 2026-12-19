import { describe, expect, it } from "vitest";
import type { PoLine, PurchaseOrder } from "./purchase-order";
import {
  billedInclTax,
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
import { billWithoutPo } from "./service-bill";

const poLine = (over: Partial<PoLine>): PoLine => ({
  id: "l1",
  materialId: "mat-1",
  qty: 3000,
  uom: "m",
  rate: 4.2,
  taxPct: 18,
  tolerancePct: 5,
  dueDate: "2026-12-05",
  receivedQty: 3000,
  invoicedQty: 0,
  ...over,
});
const po = (l: PoLine) => ({ lines: [l] }) as Pick<PurchaseOrder, "lines">;
const il = (qty: number, rate: number): InvoiceLine => ({ poLineId: "l1", materialId: "mat-1", uom: "m", qty, rate });
const inv = (lines: InvoiceLine[]): SupplierInvoice => ({
  id: "i1",
  createdAt: "t",
  updatedAt: "t",
  number: "INV-000001",
  supplierRef: "X-1",
  poId: "po1",
  supplierId: "sup-1",
  invoiceDate: "2026-12-04",
  dueDate: "2027-01-18",
  status: "draft",
  lines,
  history: [],
});
const ctx = { user: { id: "u1", name: "Test Finance", role: "finance" as const }, at: "2026-12-19T00:00:00.000Z" };

const run = (l: PoLine, qty: number, rate: number, currency?: string) => {
  const invoice = inv([il(qty, rate)]);
  const match = matchInvoice(po(l), invoice);
  const r = runMatch(invoice, match, ctx, currency ? { currency } : undefined);
  if (!r.ok) throw new Error(r.error);
  return { match, patch: r.patch };
};

describe("invoice tolerance", () => {
  it("matches 4.21 against 4.20 within the band, with the recorded sentences", () => {
    const { match, patch } = run(poLine({}), 3000, 4.21, "INR");
    expect(billedInclTax(match)).toBe(14903.4);
    expect(toleranceBand(14903.4, "INR")).toBe(74.52);
    expect(patch.status).toBe("matched");
    expect(patch.resolution).toBe("Within the invoice tolerance: ₹35.40 of ₹74.52 allowed.");
    expect(patch.history?.at(-1)?.text).toBe("Test Finance matched the invoice within tolerance: it differs by ₹35.40, ₹74.52 is allowed.");
  });

  it("leaves 4.23 as a difference", () => {
    expect(run(poLine({}), 3000, 4.23, "INR").patch.status).toBe("difference");
  });

  it("the absolute cap binds: 311 matched, 312 a difference", () => {
    const l = poLine({ qty: 400, receivedQty: 400, rate: 310, taxPct: 5 });
    expect(billedInclTax(matchInvoice(po(l), inv([il(400, 311)])))).toBe(130620);
    expect(run(l, 400, 311, "INR").patch.status).toBe("matched");
    expect(run(l, 400, 312, "INR").patch.status).toBe("difference");
    expect(run(l, 400, 309.5, "INR").patch.status).toBe("matched");
  });

  it("EUR band is 5", () => {
    const l = poLine({ qty: 300, receivedQty: 300, rate: 31, taxPct: 5 });
    expect(run(l, 300, 31.01, "EUR").patch.status).toBe("matched");
    expect(run(l, 300, 31.02, "EUR").patch.status).toBe("difference");
  });

  it("never tolerates billed quantity over what is payable", () => {
    const l = poLine({ qty: 1200, receivedQty: 1080, rate: 312, taxPct: 5 });
    const { match, patch } = run(l, 1200, 312, "INR");
    expect(match.status).toBe("difference");
    expect(invoiceTolerated(match, "INR")).toBe(false);
    expect(patch.status).toBe("difference");
  });

  it("without opts behaves as before; an unlisted currency must match exactly", () => {
    expect(run(poLine({}), 3000, 4.21).patch.status).toBe("difference");
    expect(run(poLine({}), 3000, 4.21).patch.resolution).toBeUndefined();
    expect(toleranceBand(1000, "JPY")).toBe(0);
    expect(run(poLine({}), 3000, 4.21, "JPY").patch.status).toBe("difference");
  });

  it("an exact match stays matched without a resolution", () => {
    const { patch } = run(poLine({}), 3000, 4.2, "INR");
    expect(patch.status).toBe("matched");
    expect(patch.resolution).toBeUndefined();
  });

  it("lineCause names the two causes and none when equal", () => {
    expect(lineCause({ invoicedQty: 5, payableQty: 4, invoicedRate: 1, poRate: 1 })).toBe("Billed more than delivered");
    expect(lineCause({ invoicedQty: 4, payableQty: 4, invoicedRate: 2, poRate: 1 })).toBe("Rate differs from the order");
    expect(lineCause({ invoicedQty: 4, payableQty: 4, invoicedRate: 1, poRate: 1 })).toBeUndefined();
  });
});

describe("duplicate supplier numbers", () => {
  const existing = [{ supplierId: "pack", supplierRef: "PC-0932" }];
  it("refKey ignores case, spaces and - / . _", () => {
    expect(refKey(" Pc-09/3.2_ ")).toBe("pc0932");
  });
  it("refuses look-alikes of the same supplier only", () => {
    for (const ref of ["pc 0932", "PC/0932", " PC.0932 ", "pc_0932"]) {
      expect(duplicateRefProblem("pack", ref, existing)).toBe("This supplier invoice number is already recorded.");
    }
    expect(duplicateRefProblem("pack", "PC-0933", existing)).toBeUndefined();
    expect(duplicateRefProblem("shree", "PC-0932", existing)).toBeUndefined();
  });
  it("the bill without a PO uses it", () => {
    const r = billWithoutPo(
      { companyId: "co-in", supplier: { id: "pack", status: "active", currency: "INR" }, supplierRef: "PC/0932" } as never,
      { user: { id: "u1", name: "Test Finance", role: "finance" }, at: "t" },
      { existingInvoices: existing } as never,
    );
    expect(r).toEqual({ ok: false, error: "This supplier invoice number is already recorded." });
  });
});
