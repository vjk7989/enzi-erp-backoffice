import { describe, expect, it } from "vitest";
import type { PoLine, PurchaseOrder } from "./purchase-order";
import {
  canDecideInvoice,
  canMatchInvoice,
  INVOICE_STATUSES,
  invoicedByLine,
  invoiceSubtotal,
  matchInvoice,
  releaseInvoice,
  runMatch,
  SupplierInvoiceSchema,
  transitionInvoice,
  type InvoiceLine,
  type InvoiceStatus,
  type SupplierInvoice,
} from "./supplier-invoice";

// PO-IN-000212: 1,200 m of Single jersey · Ember at ₹312, 5 % GST, 1,080 m received.
const poLine = (over: Partial<PoLine> = {}): PoLine => ({
  id: "l1",
  materialId: "mat-jer-ember",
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
const il = (over: Partial<InvoiceLine> = {}): InvoiceLine => ({ poLineId: "l1", materialId: "mat-jer-ember", uom: "m", qty: 1080, rate: 312, ...over });
const inv = (lines: InvoiceLine[], status: InvoiceStatus = "draft", over: Partial<SupplierInvoice> = {}): SupplierInvoice => ({
  id: "i1",
  createdAt: "t",
  updatedAt: "t",
  number: "INV-000001",
  supplierRef: "ST-2291",
  poId: "po-in-000212",
  supplierId: "sup-shree",
  invoiceDate: "2026-12-04",
  dueDate: "2027-01-18",
  status,
  lines,
  history: [],
  ...over,
});

const founder = { id: "usr-sujith", name: "Sujith", role: "founder" as const };
const finance = { id: "usr-farah", name: "Farah Khan", role: "finance" as const };
const sourcing = { id: "usr-aditi", name: "Aditi Rao", role: "sourcing" as const };
type U = { id: string; name: string; role: string };
const ctx = (user: U) => ({ user, at: "2026-12-10T09:00:00.000Z" }) as never;

describe("S1.12 edge: the PO-IN-000212 / ST-2291 figures", () => {
  it("120 m × ₹312 = ₹37,440, ₹39,312 with 5 % GST, and the line shows 120 m over what is payable", () => {
    const m = matchInvoice(po(), inv([il({ qty: 1200 })]));
    expect(m.lines[0].invoicedQty - m.lines[0].payableQty).toBe(120);
    expect(m.lines[0]).toMatchObject({ poRate: 312, invoicedRate: 312, taxPct: 5, difference: 37440, differenceInclTax: 39312 });
    expect(m).toMatchObject({ status: "difference", difference: 37440, differenceInclTax: 39312 });
    expect(invoiceSubtotal(inv([il({ qty: 1200 })]))).toBe(374400);
  });

  it("the same invoice for the 1,080 m that arrived matches exactly", () => {
    const m = matchInvoice(po(), inv([il({ qty: 1080 })]));
    expect(m).toMatchObject({ status: "matched", difference: 0, differenceInclTax: 0 });
  });
});

describe("S1.12 edge: invoicing more than received", () => {
  it("one unit over the received quantity is a difference (boundary: received + 1)", () => {
    const m = matchInvoice(po(), inv([il({ qty: 1081 })]));
    expect(m.status).toBe("difference");
    expect(m.difference).toBe(312);
  });

  it("exactly the received quantity is not (boundary: received)", () => {
    expect(matchInvoice(po(), inv([il({ qty: 1080 })])).status).toBe("matched");
  });

  it("over-billed quantity at a higher rate: the excess is charged at the billed rate, the rest at the rate difference", () => {
    const m = matchInvoice(po(), inv([il({ qty: 1200, rate: 320 })]));
    expect(m.difference).toBe(120 * 320 + 1080 * 8);
  });

  it("receiving more than ordered (inside tolerance) and billing what arrived is a match", () => {
    const m = matchInvoice(po([poLine({ receivedQty: 1250 })]), inv([il({ qty: 1250 })]));
    expect(m.status).toBe("matched");
  });

  it("a line that is not on the order at all is all difference", () => {
    const m = matchInvoice(po(), inv([il({ poLineId: "ghost", qty: 10, rate: 50 })]));
    expect(m.lines[0]).toMatchObject({ orderedQty: 0, receivedQty: 0, poRate: 0, difference: 500 });
    expect(m.status).toBe("difference");
  });

  it("a zero-quantity line at any rate is not a difference", () => {
    expect(matchInvoice(po(), inv([il({ qty: 0, rate: 999 })])).status).toBe("matched");
  });
});

describe("S1.12 edge: rate higher or lower than the PO", () => {
  it("a rate one paisa higher is a difference", () => {
    const m = matchInvoice(po(), inv([il({ rate: 312.01 })]));
    expect(m.status).toBe("difference");
    expect(m.difference).toBe(10.8);
  });

  it("a lower rate is a negative difference and still needs a decision", () => {
    const m = matchInvoice(po(), inv([il({ rate: 311 })]));
    expect(m.status).toBe("difference");
    expect(m.difference).toBe(-1080);
    expect(m.differenceInclTax).toBe(-1134);
  });

  it("an over-billed line and an under-priced line on the same invoice do not cancel into a match", () => {
    const p = po([poLine(), poLine({ id: "l2", rate: 100, qty: 10, receivedQty: 10, taxPct: 0 })]);
    // +312 on l1 (one metre over) and −312 on l2 (rate 31.2 under on 10)
    const m = matchInvoice(p, inv([il({ qty: 1081 }), il({ poLineId: "l2", qty: 10, rate: 68.8 })]));
    expect(m.difference).toBe(0);
    expect(m.status).toBe("difference");
  });
});

describe("S1.12 edge: tax rounding", () => {
  it("rounds to the paisa without floating-point noise", () => {
    const m = matchInvoice(po([poLine({ rate: 0.1, taxPct: 0, receivedQty: 0 })]), inv([il({ qty: 3, rate: 0.1 })]));
    expect(m.difference).toBe(0.3);
  });

  it("an 18 % line: 3 × ₹1.11 over is ₹3.33, ₹3.93 with tax", () => {
    const m = matchInvoice(po([poLine({ rate: 1.11, taxPct: 18, receivedQty: 0 })]), inv([il({ qty: 3, rate: 1.11 })]));
    expect(m.difference).toBe(3.33);
    expect(m.differenceInclTax).toBe(3.93);
  });

  it("a half paisa of tax rounds up (₹4.25 + 18 % = ₹5.015 → ₹5.02)", () => {
    const m = matchInvoice(po([poLine({ rate: 4.25, taxPct: 18, receivedQty: 0 })]), inv([il({ qty: 1, rate: 4.25 })]));
    expect(m.difference).toBe(4.25);
    expect(m.differenceInclTax).toBe(5.02);
  });

  it("a half paisa of tax rounds up (₹4.30 + 5 % = ₹4.515 → ₹4.52)", () => {
    const m = matchInvoice(po([poLine({ rate: 4.3, taxPct: 5, receivedQty: 0 })]), inv([il({ qty: 1, rate: 4.3 })]));
    expect(m.differenceInclTax).toBe(4.52);
  });

  it("each line is taxed at its own rate", () => {
    const p = po([poLine({ receivedQty: 0, rate: 100, taxPct: 5 }), poLine({ id: "l2", receivedQty: 0, rate: 100, taxPct: 18 })]);
    const m = matchInvoice(p, inv([il({ qty: 1, rate: 100 }), il({ poLineId: "l2", qty: 1, rate: 100 })]));
    expect(m.difference).toBe(200);
    expect(m.differenceInclTax).toBe(223);
  });
});

describe("S1.12 edge: a second invoice on the same PO line", () => {
  const first = inv([il({ qty: 600 })], "matched", { id: "a" });
  const second = inv([il({ qty: 600 })], "draft", { id: "b", supplierRef: "ST-2299" });

  it("the second invoice is checked against what is left after the first: 480 m payable, 120 m over", () => {
    const m = matchInvoice(po(), second, [first, second]);
    expect(m.lines[0].payableQty).toBe(480);
    expect(m.difference).toBe(37440);
  });

  it("the 120 m of over-billing on the order is counted once across both invoices, not twice", () => {
    const all = [first, second];
    const total = matchInvoice(po(), first, all).difference + matchInvoice(po(), second, all).difference;
    expect(total).toBe(120 * 312);
  });

  it("an earlier matched invoice does not turn into a difference when a later one arrives", () => {
    expect(matchInvoice(po(), first, [first]).status).toBe("matched");
    expect(matchInvoice(po(), first, [first, second]).status).toBe("matched");
  });

  it("the invoice itself in the 'others' list is not counted against itself", () => {
    expect(matchInvoice(po(), inv([il()]), [inv([il()])]).status).toBe("matched");
  });

  it("other invoices on a different line do not reduce this line's payable quantity", () => {
    const p = po([poLine(), poLine({ id: "l2" })]);
    const other = inv([il({ poLineId: "l2", qty: 1080 })], "matched", { id: "x" });
    expect(matchInvoice(p, inv([il()]), [other]).lines[0].payableQty).toBe(1080);
  });

  it("payable never goes below zero once everything received is billed elsewhere", () => {
    const other = inv([il({ qty: 1200 })], "difference", { id: "x" });
    const m = matchInvoice(po(), inv([il({ qty: 10 })]), [other]);
    expect(m.lines[0].payableQty).toBe(0);
    expect(m.difference).toBe(3120);
  });

  it("billed quantity per line adds up all invoices", () => {
    expect(invoicedByLine([first, second])).toEqual({ l1: 1200 });
    expect(invoicedByLine([])).toEqual({});
  });
});

describe("S1.12 edge: currency other than INR", () => {
  it("the match is in the order's currency, with fractional rates", () => {
    // PO-SG-000001: 500 m merino at EUR 31, 300 m received
    const p = po([poLine({ qty: 500, rate: 31, receivedQty: 300 })]);
    const m = matchInvoice(p, inv([il({ qty: 320, rate: 31 })]));
    expect(m.difference).toBe(620);
    const r = matchInvoice(po([poLine({ rate: 9.4, receivedQty: 1200, taxPct: 5 })]), inv([il({ qty: 1200, rate: 9.6 })]));
    expect(r.difference).toBe(240);
    expect(r.differenceInclTax).toBe(252);
  });
});

describe("S1.12 edge: statuses", () => {
  it("has exactly the statuses in the AC", () => {
    expect([...INVOICE_STATUSES].sort()).toEqual(["approved", "difference", "draft", "matched", "on-hold", "paid", "rejected"]);
  });

  it("paid cannot go back: not to approved, on-hold or paid again, not released, not re-matched", () => {
    const paid = inv([il()], "paid");
    for (const to of ["approved", "on-hold", "paid"] as const) expect(transitionInvoice(paid, to, ctx(founder), { note: "x" }).ok).toBe(false);
    expect(releaseInvoice(paid, ctx(founder)).ok).toBe(false);
    expect(runMatch(paid, matchInvoice(po(), paid), ctx(founder)).ok).toBe(false);
  });

  it("a draft cannot be approved, held or paid before matching", () => {
    for (const to of ["approved", "on-hold", "paid"] as const) expect(transitionInvoice(inv([il()]), to, ctx(finance), { note: "x" }).ok).toBe(false);
  });

  it("a difference cannot be paid straight away", () => {
    expect(transitionInvoice(inv([il()], "difference"), "paid", ctx(finance)).ok).toBe(false);
  });

  it("an on-hold invoice is neither approved, paid nor held again until released", () => {
    const held = inv([il()], "on-hold", { heldFrom: "approved", holdReason: "x" });
    for (const to of ["approved", "on-hold", "paid"] as const) expect(transitionInvoice(held, to, ctx(finance), { note: "y" }).ok).toBe(false);
  });

  it("a matched invoice is not matched again", () => {
    expect(runMatch(inv([il()], "matched"), matchInvoice(po(), inv([il()])), ctx(finance)).ok).toBe(false);
  });
});

describe("S1.12 edge: on-hold release returns to the right status", () => {
  for (const from of ["matched", "difference", "approved"] as const) {
    it(`held from ${from}, released back to ${from}, and the hold fields are cleared`, () => {
      const h = transitionInvoice(inv([il()], from), "on-hold", ctx(finance), { note: "Bank details" });
      expect(h.ok).toBe(true);
      if (!h.ok) return;
      const held = { ...inv([il()], from), ...h.patch } as SupplierInvoice;
      expect(held).toMatchObject({ status: "on-hold", heldFrom: from });
      const r = releaseInvoice(held, ctx(founder));
      expect(r.ok && r.patch).toMatchObject({ status: from, heldFrom: undefined, holdReason: undefined });
    });
  }

  it("an approved invoice held and released can then be paid", () => {
    const h = transitionInvoice(inv([il()], "approved"), "on-hold", ctx(finance), { note: "Check bank" });
    const held = { ...inv([il()], "approved"), ...(h.ok ? h.patch : {}) } as SupplierInvoice;
    const r = releaseInvoice(held, ctx(finance));
    const back = { ...held, ...(r.ok ? r.patch : {}) } as SupplierInvoice;
    expect(transitionInvoice(back, "paid", ctx(finance)).ok).toBe(true);
  });

  it("a released difference still needs a note before approval", () => {
    const back = inv([il()], "difference");
    const r = releaseInvoice(inv([il()], "on-hold", { heldFrom: "difference" }), ctx(finance));
    expect(r.ok && r.patch.status).toBe("difference");
    expect(transitionInvoice(back, "approved", ctx(finance)).ok).toBe(false);
  });

  it("the hold reason is trimmed, and a reason of only spaces is refused", () => {
    expect(transitionInvoice(inv([il()], "matched"), "on-hold", ctx(finance), { note: "   " }).ok).toBe(false);
    const h = transitionInvoice(inv([il()], "matched"), "on-hold", ctx(finance), { note: "  Bank details  " });
    expect(h.ok && h.patch.holdReason).toBe("Bank details");
  });

  it("a note of only spaces does not approve a difference", () => {
    expect(transitionInvoice(inv([il()], "difference"), "approved", ctx(finance), { note: "  \n " }).ok).toBe(false);
  });

  it("a matched invoice approves without a note, and gets no resolution", () => {
    const r = transitionInvoice(inv([il()], "matched"), "approved", ctx(finance));
    expect(r.ok && r.patch.status).toBe("approved");
    expect(r.ok && r.patch.resolution).toBeUndefined();
  });
});

describe("S1.12 edge: roles", () => {
  const roles = ["founder", "sourcing", "designer", "qc", "finance", "warehouse"];

  it("sourcing, finance and the founder match; nobody else", () => {
    expect(roles.filter((role) => canMatchInvoice({ role })).sort()).toEqual(["finance", "founder", "sourcing"]);
  });

  it("only finance and the founder approve, hold, release and pay", () => {
    expect(roles.filter((role) => canDecideInvoice({ role })).sort()).toEqual(["finance", "founder"]);
    const qc = { id: "u", name: "Meera Iyer", role: "qc" };
    const wh = { id: "w", name: "Rajesh Patil", role: "warehouse" };
    for (const user of [sourcing, qc, wh]) {
      expect(transitionInvoice(inv([il()], "matched"), "approved", ctx(user)).ok).toBe(false);
      expect(transitionInvoice(inv([il()], "matched"), "on-hold", ctx(user), { note: "x" }).ok).toBe(false);
      expect(transitionInvoice(inv([il()], "approved"), "paid", ctx(user)).ok).toBe(false);
      expect(releaseInvoice(inv([il()], "on-hold", { heldFrom: "matched" }), ctx(user)).ok).toBe(false);
    }
  });

  it("the founder can do every step", () => {
    const m = matchInvoice(po(), inv([il()]));
    expect(runMatch(inv([il()]), m, ctx(founder)).ok).toBe(true);
    expect(transitionInvoice(inv([il()], "difference"), "approved", ctx(founder), { note: "ok" }).ok).toBe(true);
    expect(transitionInvoice(inv([il()], "approved"), "paid", ctx(founder)).ok).toBe(true);
    expect(releaseInvoice(inv([il()], "on-hold", { heldFrom: "approved" }), ctx(founder)).ok).toBe(true);
  });

  it("warehouse and qc cannot match", () => {
    const m = matchInvoice(po(), inv([il()]));
    expect(runMatch(inv([il()]), m, ctx({ id: "w", name: "Rajesh Patil", role: "warehouse" })).ok).toBe(false);
  });
});

describe("S1.12 edge: schema", () => {
  it("refuses an empty, spaces-only supplier number and keeps a trimmed one", () => {
    expect(SupplierInvoiceSchema.safeParse(inv([il()], "draft", { supplierRef: "" })).success).toBe(false);
    expect(SupplierInvoiceSchema.safeParse(inv([il()], "draft", { supplierRef: "\t " })).success).toBe(false);
    const r = SupplierInvoiceSchema.safeParse(inv([il()], "draft", { supplierRef: "  ST-2291 " }));
    expect(r.success && r.data.supplierRef).toBe("ST-2291");
  });

  it("refuses a negative rate and an unknown status; zero is allowed", () => {
    expect(SupplierInvoiceSchema.safeParse(inv([il({ rate: -0.01 })])).success).toBe(false);
    expect(SupplierInvoiceSchema.safeParse(inv([il()], "cancelled" as InvoiceStatus)).success).toBe(false);
    expect(SupplierInvoiceSchema.safeParse(inv([il({ qty: 0, rate: 0 })])).success).toBe(true);
  });

  it("refuses an invoice date that is not a calendar date", () => {
    expect(SupplierInvoiceSchema.safeParse(inv([il()], "draft", { invoiceDate: "04/12/2026" })).success).toBe(false);
  });
});
