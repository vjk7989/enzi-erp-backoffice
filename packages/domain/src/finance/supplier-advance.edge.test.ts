/** E13.4 edge cases: R5 advance terms, rounding, refusal order and the SG-book posting (ADR-179 note, ADR-183). */
import { describe, expect, it } from "vitest";

import { localToday } from "../dates";
import type { PurchaseOrder } from "../procurement/purchase-order";
import type { Book } from "./books";
import { validateJournal } from "./journal";
import type { RateRow } from "./money";
import { advanceDue, advancePct, advanceProblems, postAdvance } from "./supplier-advance";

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
/** An Indian order: 800 m × ₹340 + 5 % tax = ₹2,85,600.00. */
const inPo = (over: Partial<PurchaseOrder> = {}) =>
  po({
    id: "po-in-000218",
    number: "PO-IN-000218",
    status: "sent",
    currency: "INR",
    fxRate: 1,
    paymentTerms: "10% advance",
    lines: [{ id: "l1", materialId: "m1", qty: 800, uom: "m", rate: 340, taxPct: 5, tolerancePct: 0, receivedQty: 0, invoicedQty: 0, dueDate: "2026-12-30" }],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
    ...over,
  });
const finance = { role: "finance" as const };
const sourcing = { role: "sourcing" as const };
const TODAY = localToday(new Date(2026, 11, 19, 10, 0));
const DAY_AFTER = localToday(new Date(2026, 11, 20, 10, 0));

describe("advancePct reads the first 'N % advance' in the terms", () => {
  it.each([
    ["30 % advance, 70% on shipment", 30],
    ["30%advance", 30],
    ["ADVANCE: none", 0],
    ["Advance 50%", 0], // the % must come before the word
    ["0% advance", 0],
    ["100% advance", 100],
    ["100.01% advance", 0],
    ["101% advance", 0],
    ["20% on order, 30% advance, 50% advance on dispatch", 30], // the first one that says "advance"
    ["10% advance, 40% advance", 10],
  ])("%j gives %d", (terms, pct) => expect(advancePct(terms)).toBe(pct));
});

describe("advanceDue rounds to the minor unit", () => {
  const one = (rate: number, terms: string) =>
    po({ paymentTerms: terms, charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, lines: [{ ...po().lines[0]!, qty: 1, rate, taxPct: 0 }] });
  it("a half cent rounds up: 50 % of €33.35 is €16.68", () => expect(advanceDue(one(33.35, "50% advance"))).toBe(16.68));
  it("30 % of €33.33 is €10.00, not 9.999", () => expect(advanceDue(one(33.33, "30% advance"))).toBe(10));
  it("100 % is the whole order", () => expect(advanceDue(inPo({ paymentTerms: "100% advance" }))).toBe(285600));
});

describe("advanceProblems: the R5 sentences in their order", () => {
  const check = (p: PurchaseOrder, amount: number, paidOn: string, user: { role: "finance" | "sourcing" } | null = finance, existing: Parameters<typeof advanceProblems>[3] = []) =>
    advanceProblems(p, amount, paidOn, existing, TODAY, user);

  it("no user at all is refused like sourcing", () => {
    expect(check(po(), 10, TODAY, null)).toBe("Only finance or the founder can record an advance.");
    expect(check(po(), 10, TODAY, sourcing)).toBe("Only finance or the founder can record an advance.");
  });
  it("no advance in the terms comes before a wrong status", () =>
    expect(check(po({ paymentTerms: "Net 45 days", status: "draft" }), 10, TODAY)).toBe("PO-SG-000001 has no advance in its terms (Net 45 days)."));
  it("a wrong status comes before a bad amount, date and the amount left", () =>
    expect(check(po({ status: "cancelled" }), -5, DAY_AFTER)).toBe("PO-SG-000001 is cancelled; an advance is paid only on an order that is out with the supplier."));
  it("a bad amount comes before a date after today", () => expect(check(po(), 0, DAY_AFTER)).toBe("Enter the advance paid, above zero."));
  it("a date after today comes before an amount over what is left", () => expect(check(po(), 9999, DAY_AFTER)).toBe("The payment date cannot be after today."));
  it("today itself is fine; tomorrow and a non-date are not", () => {
    expect(check(po(), 10, TODAY)).toBeUndefined();
    expect(check(po(), 10, DAY_AFTER)).toBe("The payment date cannot be after today.");
    expect(check(po(), 10, "")).toBe("The payment date cannot be after today.");
  });
  it("one cent and exactly what is left pass; one cent over does not", () => {
    expect(check(po(), 0.01, TODAY)).toBeUndefined();
    expect(check(po(), 5044.5, TODAY)).toBeUndefined();
    expect(check(po(), 5044.51, TODAY)).toBe("PO-SG-000001 has €5,044.50 of advance in its terms and €0.00 paid; €5,044.51 is more than the €5,044.50 left.");
  });
  it("an Indian order speaks rupees in lakh grouping", () =>
    expect(check(inPo({ paymentTerms: "100% advance" }), 300000, TODAY)).toBe("PO-IN-000218 has ₹2,85,600.00 of advance in its terms and ₹0.00 paid; ₹3,00,000.00 is more than the ₹2,85,600.00 left."));
  it("paid above the due never shows a negative amount left", () =>
    expect(check(po(), 1, TODAY, finance, [{ poId: "po-sg-000001", amount: 6000, status: "used" }])).toBe(
      "PO-SG-000001 has €5,044.50 of advance in its terms and €6,000.00 paid; €1.00 is more than the €0.00 left.",
    ));
});

describe("postAdvance: every advance posts in the SG book at the paid-on rate", () => {
  const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [] });
  const books = [book("co-in", "INR"), book("co-sg", "SGD")];
  /** SGD→INR only, as the seed has; INR→SGD is its inverse. */
  const rates: RateRow[] = [
    { from: "SGD", to: "INR", date: "2026-11-01", rate: 62.4 },
    { from: "SGD", to: "INR", date: "2026-12-08", rate: 62 },
  ];
  const inr = { id: "adv-000007", number: "ADV-000007", supplierId: "sup-kavya", currency: "INR", amount: 6240, paidOn: "2026-11-20" };

  it("an INR advance on an Indian order posts Dr 2000 (fx INR) / Cr 1100 in co-sg, at the November rate", () => {
    const r = postAdvance({ advance: inr, rates, books });
    if ("refusal" in r) throw new Error(r.refusal);
    const d = r.drafts[0]!;
    expect(d).toMatchObject({ companyId: "co-sg", date: "2026-11-20", source: { type: "supplier-advance", id: "adv-000007", key: "supplier-advance:adv-000007" } });
    expect(d.lines).toEqual([
      { account: "2000", debit: 10000, credit: 0, fx: { currency: "INR", amount: 624000 } },
      { account: "1100", debit: 0, credit: 10000 },
    ]);
    expect(validateJournal(d, books[1]!)).toBeUndefined();
  });
  it("the same rupees paid after the December rate convert at that rate", () => {
    const r = postAdvance({ advance: { ...inr, paidOn: TODAY }, rates, books });
    if ("refusal" in r) throw new Error(r.refusal);
    expect(r.drafts[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["2000", 10065, 0], ["1100", 0, 10065]]); // 6,240 / 62 = 100.645…
  });
  it("a payment before any rate is refused with the rate to add, never booked in co-in", () => {
    expect(postAdvance({ advance: { ...inr, paidOn: "2026-10-31" }, rates, books })).toEqual({ refusal: "Add the INR→SGD rate for 2026-10-31" });
    expect(postAdvance({ advance: inr, rates, books: [books[0]!] })).toEqual({ refusal: "There is no book for co-sg." });
  });
});
