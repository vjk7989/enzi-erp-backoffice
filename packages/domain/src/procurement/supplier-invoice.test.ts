import { describe, expect, it } from "vitest";
import type { PoLine, PurchaseOrder } from "./purchase-order";
import {
  invoicedByLine,
  countedInvoices,
  duplicateRefProblem,
  invoiceSubtotal,
  rejectInvoice,
  matchInvoice,
  releaseInvoice,
  runMatch,
  SupplierInvoiceSchema,
  transitionInvoice,
  type InvoiceLine,
  type InvoiceStatus,
  type SupplierInvoice,
} from "./supplier-invoice";

const poLine = (over: Partial<PoLine> = {}): PoLine => ({
  id: "l1",
  materialId: "mat-1",
  qty: 1200,
  uom: "m",
  rate: 312,
  taxPct: 5,
  tolerancePct: 5,
  dueDate: "2026-12-05",
  receivedQty: 1080,
  invoicedQty: 0,
  ...over,
});
const po = (lines: PoLine[] = [poLine()]) => ({ lines }) as Pick<PurchaseOrder, "lines">;

const il = (over: Partial<InvoiceLine> = {}): InvoiceLine => ({ poLineId: "l1", materialId: "mat-1", uom: "m", qty: 1080, rate: 312, ...over });
const inv = (lines: InvoiceLine[], status: InvoiceStatus = "draft", over: Partial<SupplierInvoice> = {}): SupplierInvoice => ({
  id: "i1",
  createdAt: "t",
  updatedAt: "t",
  number: "INV-000001",
  supplierRef: "ST-2291",
  poId: "po1",
  supplierId: "sup-shree",
  invoiceDate: "2026-12-04",
  dueDate: "2027-01-18",
  status,
  lines,
  history: [],
  ...over,
});

const finance = { id: "u1", name: "Farah Khan", role: "finance" as const };
const sourcing = { id: "u2", name: "Aditi Rao", role: "sourcing" as const };
const designer = { id: "u3", name: "Kabir Menon", role: "designer" as const };
const ctx = (user: typeof finance | typeof sourcing | typeof designer) => ({ user, at: "2026-12-10T09:00:00.000Z" });

describe("matchInvoice", () => {
  it("matches when billed quantity equals what arrived at the order's rate", () => {
    const m = matchInvoice(po(), inv([il()]));
    expect(m.status).toBe("matched");
    expect(m.difference).toBe(0);
  });

  it("the design case: 1,200 m billed against 1,080 m received is 120 m × ₹312 = ₹37,440, ₹39,312 with 5% tax", () => {
    const m = matchInvoice(po(), inv([il({ qty: 1200 })]));
    expect(m.status).toBe("difference");
    expect(m.difference).toBe(37440);
    expect(m.differenceInclTax).toBe(39312);
    expect(m.lines[0]).toMatchObject({ payableQty: 1080, invoicedQty: 1200, receivedQty: 1080, orderedQty: 1200 });
  });

  it("a higher rate on matched quantity is a difference; a lower one is a negative difference", () => {
    expect(matchInvoice(po(), inv([il({ rate: 320 })])).difference).toBe(8640); // 1,080 × 8
    expect(matchInvoice(po(), inv([il({ rate: 300 })])).difference).toBe(-12960);
  });

  it("billing less than received is not a difference: the rest is billed later", () => {
    expect(matchInvoice(po(), inv([il({ qty: 600 })])).status).toBe("matched");
  });

  it("counts what other invoices already billed against what arrived", () => {
    const first = inv([il({ qty: 600 })], "matched", { id: "i0" });
    const second = inv([il({ qty: 600 })]);
    const m = matchInvoice(po(), second, [first, second]);
    expect(m.lines[0].payableQty).toBe(480);
    expect(m.difference).toBe(120 * 312);
  });

  it("an invoice on a line nothing was received for is all difference", () => {
    const m = matchInvoice(po([poLine({ receivedQty: 0 })]), inv([il({ qty: 10 })]));
    expect(m.difference).toBe(3120);
  });

  it("sums several lines", () => {
    const p = po([poLine(), poLine({ id: "l2", rate: 10, receivedQty: 100, qty: 100, taxPct: 0 })]);
    const m = matchInvoice(p, inv([il({ qty: 1200 }), il({ poLineId: "l2", qty: 100, rate: 11 })]));
    expect(m.difference).toBe(37440 + 100);
    expect(m.differenceInclTax).toBe(39312 + 100);
  });
});

describe("helpers", () => {
  it("subtotal and billed quantity per order line", () => {
    const a = inv([il({ qty: 100, rate: 2.5 })]);
    expect(invoiceSubtotal(a)).toBe(250);
    expect(invoicedByLine([a, inv([il({ qty: 50 })])])).toEqual({ l1: 150 });
  });
  it("schema needs the supplier's own invoice number and a line", () => {
    expect(SupplierInvoiceSchema.safeParse(inv([il()])).success).toBe(true);
    expect(SupplierInvoiceSchema.safeParse(inv([il()], "draft", { supplierRef: " " })).success).toBe(false);
    expect(SupplierInvoiceSchema.safeParse(inv([])).success).toBe(false);
    expect(SupplierInvoiceSchema.safeParse(inv([il({ qty: -1 })])).success).toBe(false);
  });
});

describe("runMatch", () => {
  it("moves a draft to the match result with a history line", () => {
    const m = matchInvoice(po(), inv([il({ qty: 1200 })]));
    const r = runMatch(inv([il({ qty: 1200 })]), m, ctx(sourcing));
    expect(r.ok && r.patch.status).toBe("difference");
    expect(r.ok && r.patch.history?.[0].by).toBe("Aditi Rao");
  });
  it("refuses a non-draft and a role that cannot match", () => {
    const m = matchInvoice(po(), inv([il()]));
    expect(runMatch(inv([il()], "matched"), m, ctx(finance)).ok).toBe(false);
    expect(runMatch(inv([il()]), m, ctx(designer)).ok).toBe(false);
  });
});

describe("transitionInvoice", () => {
  it("approves a matched invoice and pays an approved one, for finance", () => {
    const a = transitionInvoice(inv([il()], "matched"), "approved", ctx(finance));
    expect(a.ok && a.patch.status).toBe("approved");
    const p = transitionInvoice(inv([il()], "approved"), "paid", ctx(finance));
    expect(p.ok && p.patch.status).toBe("paid");
  });
  it("cannot pay before approval, and a paid invoice goes nowhere", () => {
    expect(transitionInvoice(inv([il()], "matched"), "paid", ctx(finance)).ok).toBe(false);
    expect(transitionInvoice(inv([il()], "paid"), "on-hold", ctx(finance), { note: "x" }).ok).toBe(false);
    expect(transitionInvoice(inv([il()], "draft"), "approved", ctx(finance)).ok).toBe(false);
  });
  it("approving a difference needs a note, and keeps it as the resolution", () => {
    expect(transitionInvoice(inv([il()], "difference"), "approved", ctx(finance)).ok).toBe(false);
    const r = transitionInvoice(inv([il()], "difference"), "approved", ctx(finance), { note: "Supplier agreed to credit" });
    expect(r.ok && r.patch.resolution).toBe("Supplier agreed to credit");
  });
  it("only finance and the founder decide", () => {
    expect(transitionInvoice(inv([il()], "matched"), "approved", ctx(sourcing)).ok).toBe(false);
    expect(transitionInvoice(inv([il()], "matched"), "approved", ctx(designer)).ok).toBe(false);
  });
  it("holding needs a reason, remembers where it came from, and release goes back", () => {
    expect(transitionInvoice(inv([il()], "difference"), "on-hold", ctx(finance)).ok).toBe(false);
    const h = transitionInvoice(inv([il()], "difference"), "on-hold", ctx(finance), { note: "Waiting for the credit note" });
    expect(h.ok && h.patch).toMatchObject({ status: "on-hold", heldFrom: "difference", holdReason: "Waiting for the credit note" });
    const held = inv([il()], "on-hold", { heldFrom: "difference" });
    const rel = releaseInvoice(held, ctx(finance));
    expect(rel.ok && rel.patch.status).toBe("difference");
    expect(releaseInvoice(inv([il()], "matched"), ctx(finance)).ok).toBe(false);
    expect(releaseInvoice(held, ctx(sourcing)).ok).toBe(false);
  });
});

describe("rejectInvoice", () => {
  const line = [il()];
  it("is allowed before approval, with a reason, by finance", () => {
    for (const from of [inv(line), inv(line, "matched"), inv(line, "difference"), inv(line, "on-hold", { heldFrom: "matched" }), inv(line, "on-hold")]) {
      expect(rejectInvoice(from, " wrong ", ctx(finance))).toMatchObject({ ok: true, patch: { status: "rejected", rejectReason: "wrong" } });
    }
    expect(rejectInvoice(inv(line), "  ", ctx(finance)).ok).toBe(false);
    expect(rejectInvoice(inv(line), "wrong", ctx(sourcing)).ok).toBe(false);
  });
  it("refuses an approved (also held), paid or rejected invoice", () => {
    const approved = { ok: false, error: "This invoice is approved and in the books; ask the supplier for a credit note." };
    expect(rejectInvoice(inv(line, "approved"), "x", ctx(finance))).toEqual(approved);
    expect(rejectInvoice(inv(line, "on-hold", { heldFrom: "approved" }), "x", ctx(finance))).toEqual(approved);
    expect(rejectInvoice(inv(line, "paid"), "x", ctx(finance)).ok).toBe(false);
    expect(rejectInvoice(inv(line, "rejected"), "x", ctx(finance)).ok).toBe(false);
  });
  it("stops counting as billed and frees the supplier's number", () => {
    const gone = inv(line, "rejected", { invoiceDate: "2026-12-01" });
    expect(countedInvoices([gone])).toEqual([]);
    expect(invoicedByLine([gone])).toEqual({});
    expect(duplicateRefProblem("sup-shree", "ST-2291", [gone])).toBeUndefined();
    expect(matchInvoice(po(), inv(line, "draft", { id: "i2", invoiceDate: "2026-12-05" }), [gone]).status).toBe("matched");
  });
});
