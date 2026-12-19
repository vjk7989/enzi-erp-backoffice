import { describe, expect, it } from "vitest";

import type { PurchaseOrder } from "../procurement/purchase-order";
import type { Book } from "./books";
import { validateJournal } from "./journal";
import type { RateRow } from "./money";
import { advanceDue, advanceMoney, advanceProblems, advancePct, postAdvance } from "./supplier-advance";

const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder =>
  ({
    id: "po-sg-000001",
    number: "PO-SG-000001",
    kind: "goods",
    status: "partly-received",
    currency: "EUR",
    fxRate: 90,
    paymentTerms: "30% advance, 70% on shipment",
    lines: [{ id: "l1", materialId: "m1", qty: 500, uom: "m", rate: 31, taxPct: 5, tolerancePct: 0, receivedQty: 0, invoicedQty: 0, dueDate: "2026-12-30" }],
    charges: { freight: 480, insurance: 60, duty: 0, other: 0 },
    ...over,
  }) as PurchaseOrder;
const finance = { id: "u1", name: "Test Finance", role: "finance" as const };
const sourcing = { id: "u2", name: "Test Sourcing", role: "sourcing" as const };
const TODAY = "2026-12-19";

describe("advancePct", () => {
  it.each([
    ["30% advance, 70% on shipment", 30],
    ["50% advance, 50% before dispatch", 50],
    ["Net 45 days", 0],
    ["12.5 % Advance", 12.5],
    ["150% advance", 0],
    ["", 0],
  ])("%j gives %d", (terms, pct) => expect(advancePct(terms)).toBe(pct));
});

describe("advanceDue", () => {
  it("PO-SG-000001 is 30% of EUR 16,815.00", () => expect(advanceDue(po())).toBe(5044.5));
  it("is 0 when the terms have no advance", () => expect(advanceDue(po({ paymentTerms: "Net 30 days" }))).toBe(0));
});

describe("advanceProblems", () => {
  const ok = (amount = 5044.5, paidOn = TODAY, existing: Parameters<typeof advanceProblems>[3] = [], p = po(), user = finance) => advanceProblems(p, amount, paidOn, existing, TODAY, user);
  it("accepts the full advance", () => expect(ok()).toBeUndefined());
  it("checks in order: role first", () => expect(ok(0, "2027-01-01", [], po({ paymentTerms: "Net 30" }), sourcing as never)).toBe("Only finance or the founder can record an advance."));
  it("no advance in the terms", () => expect(ok(10, TODAY, [], po({ number: "PO-IN-000210", paymentTerms: "Net 30 days" }))).toBe("PO-IN-000210 has no advance in its terms (Net 30 days)."));
  it("wrong status", () => expect(ok(10, TODAY, [], po({ status: "draft" }))).toBe("PO-SG-000001 is draft; an advance is paid only on an order that is out with the supplier."));
  it.each([0, -1, 10.005, Number.NaN])("amount %s", (a) => expect(ok(a)).toBe("Enter the advance paid, above zero."));
  it("a date after today or not real", () => {
    expect(ok(10, "2026-12-20")).toBe("The payment date cannot be after today.");
    expect(ok(10, "2026-02-30")).toBe("The payment date cannot be after today.");
  });
  it("more than is left", () => {
    expect(ok(6000)).toBe("PO-SG-000001 has €5,044.50 of advance in its terms and €0.00 paid; €6,000.00 is more than the €5,044.50 left.");
    const paid = [{ poId: "po-sg-000001", amount: 5000, status: "open" as const }];
    expect(ok(50, TODAY, paid)).toBe("PO-SG-000001 has €5,044.50 of advance in its terms and €5,000.00 paid; €50.00 is more than the €44.50 left.");
    expect(ok(44.5, TODAY, paid)).toBeUndefined();
  });
  it("a refunded advance, and another order's, do not count as paid", () => {
    const rows = [
      { poId: "po-sg-000001", amount: 5000, status: "refunded" as const },
      { poId: "other", amount: 5000, status: "open" as const },
    ];
    expect(ok(5044.5, TODAY, rows)).toBeUndefined();
  });
  it("every out-with-the-supplier status is allowed", () => {
    for (const s of ["sent", "confirmed", "in-production", "shipped", "partly-received"] as const) expect(ok(10, TODAY, [], po({ status: s }))).toBeUndefined();
    expect(ok(10, TODAY, [], po({ status: "received" }))).toMatch(/is received; an advance/);
  });
});

describe("postAdvance", () => {
  const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
  const books = [book("co-sg", "SGD"), book("co-in", "INR")];
  const rates: RateRow[] = [{ from: "EUR", to: "SGD", date: "2026-11-01", rate: 1.44 }];
  const advance = { id: "adv-000001", number: "ADV-000001", supplierId: "sup-valbiella", currency: "EUR", amount: 5044.5, paidOn: TODAY };

  it("posts Dr 2000 S$7,264.08 (EUR 5,044.50) / Cr 1100 in the SG book under supplier-advance:<id>", () => {
    const r = postAdvance({ advance, rates, books });
    if ("refusal" in r) throw new Error(r.refusal);
    expect(r.drafts).toHaveLength(1);
    const d = r.drafts[0]!;
    expect(d.companyId).toBe("co-sg");
    expect(d.date).toBe(TODAY);
    expect(d.source).toEqual({ type: "supplier-advance", id: "adv-000001", key: "supplier-advance:adv-000001" });
    expect(d.lines).toEqual([
      { account: "2000", debit: 726408, credit: 0, fx: { currency: "EUR", amount: 504450 } },
      { account: "1100", debit: 0, credit: 726408 },
    ]);
    expect(validateJournal(d, books[0]!)).toBeUndefined();
  });
  it("an SGD advance has no foreign-currency tag", () => {
    const r = postAdvance({ advance: { ...advance, currency: "SGD", amount: 100 }, rates, books });
    if ("refusal" in r) throw new Error(r.refusal);
    expect(r.drafts[0]!.lines).toEqual([{ account: "2000", debit: 10000, credit: 0 }, { account: "1100", debit: 0, credit: 10000 }]);
  });
  it("asks for a missing rate and a missing book", () => {
    expect(postAdvance({ advance, rates: [], books })).toEqual({ refusal: "Add the EUR→SGD rate for 2026-12-19" });
    expect(postAdvance({ advance, rates, books: [] })).toEqual({ refusal: "There is no book for co-sg." });
  });
  it("money text", () => {
    expect(advanceMoney(1953, "INR")).toBe("₹1,953.00");
    expect(advanceMoney(15.99, "SGD")).toBe("S$15.99");
    expect(advanceMoney(5, "CNY")).toBe("CNY 5.00");
  });
});
