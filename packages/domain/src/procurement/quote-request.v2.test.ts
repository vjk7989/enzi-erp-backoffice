import { describe, expect, it } from "vitest";

import {
  awardByLine,
  awardRfq,
  compareQuotes,
  defaultPicks,
  isExpired,
  isLateQuote,
  lastPaid,
  pctVsLastPaid,
  recordQuote,
  type Rfq,
  type SupplierQuote,
} from "./quote-request";
import type { Actor } from "./requisition";

const user = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const ctx = (role: Actor["role"] = "sourcing") => ({ user: user(role), at: "2026-12-10T10:00:00.000Z" });
const name = (id: string) => id.toUpperCase();
const TODAY = "2026-12-10";

const quote = (supplierId: string, rates: Record<string, number>, over: Partial<SupplierQuote> = {}): SupplierQuote => ({
  supplierId,
  receivedAt: "2026-12-09",
  currency: "INR",
  fxToInr: 1,
  leadTimeDays: 20,
  validUntil: "2027-01-15",
  rates,
  ...over,
});

const rfq = (over: Partial<Rfq> = {}): Rfq => ({
  id: "q1",
  createdAt: "t",
  updatedAt: "t",
  number: "RFQ-000001",
  title: "Jersey",
  dueDate: "2026-12-20",
  supplierIds: ["a", "b", "c"],
  lines: [
    { id: "l1", description: "Jersey", qty: 100, uom: "kg" },
    { id: "l2", description: "Rib", qty: 50, uom: "kg" },
  ],
  quotes: [quote("a", { l1: 10, l2: 20 }), quote("b", { l1: 12, l2: 15 }, { leadTimeDays: 7 }), quote("c", { l1: 9, l2: 30 }, { validUntil: "2026-12-01" })],
  status: "quotes-in",
  history: [],
  ...over,
});

describe("expired and late quotes", () => {
  it("an expired quote cannot win a line or the total", () => {
    const cmp = compareQuotes(rfq(), TODAY);
    expect(cmp.cheapestByLine.l1).toEqual(["a"]); // c is cheaper but expired
    expect(cmp.cheapestOverall).toEqual(["b"]);
    expect(isExpired(quote("c", {}, { validUntil: "2026-12-01" }), TODAY)).toBe(true);
    expect(isExpired(quote("a", {}, { validUntil: TODAY }), TODAY)).toBe(false);
  });
  it("defaultPicks takes the cheapest valid quote per line and leaves out lines nobody valid quoted", () => {
    expect(defaultPicks(rfq(), TODAY)).toEqual({ l1: "a", l2: "b" });
    expect(defaultPicks(rfq({ quotes: [quote("c", { l1: 9 }, { validUntil: "2026-12-01" })] }), TODAY)).toEqual({});
  });
  it("whole-quote award refuses an expired quote", () => {
    const r = rfq({ quotes: [quote("c", { l1: 9, l2: 30 }, { validUntil: "2026-12-01" })] });
    expect(awardRfq(r, "c", "C", ctx(), undefined, TODAY)).toEqual({ ok: false, error: "That quote has expired, so it cannot be awarded." });
  });
  it("a quote after the answer-by date is accepted but labelled late", () => {
    const sent = rfq({ status: "sent", quotes: [] });
    const late = quote("a", { l1: 10 }, { receivedAt: "2026-12-21" });
    expect(isLateQuote(sent, late)).toBe(true);
    expect(isLateQuote(sent, quote("a", {}, { receivedAt: "2026-12-20" }))).toBe(false);
    const r = recordQuote(sent, late, "A", ctx());
    expect(r.ok && r.patch.history?.at(-1)?.text).toContain(", late.");
  });
});

describe("awardByLine", () => {
  it("expired quote cannot win a line", () => {
    const r = awardByLine(rfq(), { l1: "c", l2: "b" }, {}, name, ctx(), "because", TODAY);
    expect(r).toMatchObject({ ok: false });
  });
  it("groups lines per supplier, with cheapest / fastest / typed sentences", () => {
    const r = awardByLine(rfq(), { l1: "a", l2: "b" }, {}, name, ctx(), undefined, TODAY);
    expect(r.ok && r.patch.groups).toEqual([
      { supplierId: "a", lineIds: ["l1"], why: "Chosen because it was the cheapest valid quote." },
      { supplierId: "b", lineIds: ["l2"], why: "Chosen because it was the cheapest valid quote." },
    ]);
    const fast = awardByLine(rfq(), { l1: "b", l2: "b" }, {}, name, ctx(), undefined, TODAY);
    expect(fast.ok && fast.patch.groups).toEqual([{ supplierId: "b", lineIds: ["l1", "l2"], why: "Chosen because it was the fastest valid quote." }]);
    expect(fast.ok && fast.patch.awardedSupplierId).toBe("b");
  });
  it("needs a typed reason when the pick is neither cheapest nor fastest", () => {
    const r = rfq({ quotes: [quote("a", { l1: 10, l2: 20 }), quote("b", { l1: 12, l2: 15 }, { leadTimeDays: 7 })] });
    expect(awardByLine(r, { l1: "a", l2: "a" }, {}, name, ctx(), undefined, TODAY)).toMatchObject({ ok: false });
    const typed = awardByLine(r, { l1: "a", l2: "a" }, {}, name, ctx(), "Best quality", TODAY);
    expect(typed.ok && typed.patch.groups[0].why).toBe("Chosen: Best quality");
  });
  it("saves a trimmed reject reason on each losing quote only", () => {
    const r = awardByLine(rfq(), { l1: "a", l2: "b" }, { c: "  Quote expired ", a: "ignored: a won" }, name, ctx(), undefined, TODAY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.quotes?.find((q) => q.supplierId === "c")?.rejectReason).toBe("Quote expired");
    expect(r.patch.quotes?.find((q) => q.supplierId === "a")?.rejectReason).toBeUndefined();
    expect(r.patch).toMatchObject({ status: "awarded", awards: { l1: "a", l2: "b" } });
  });
  it("needs quote.award, a quote with the line, and quotes-in", () => {
    expect(awardByLine(rfq(), { l1: "a", l2: "b" }, {}, name, ctx("designer"), undefined, TODAY)).toMatchObject({ ok: false });
    expect(awardByLine(rfq(), { l1: "a" }, {}, name, ctx(), undefined, TODAY)).toMatchObject({ ok: false });
    expect(awardByLine(rfq({ status: "awarded" }), { l1: "a", l2: "b" }, {}, name, ctx(), undefined, TODAY)).toMatchObject({ ok: false });
  });
});

describe("lastPaid", () => {
  const po = (over: object) => ({ number: "PO-1", status: "sent" as const, orderDate: "2026-10-01", fxRate: 1, lines: [{ materialId: "m1", rate: 100 }], ...over }) as never;
  it("is nothing without history", () => {
    expect(lastPaid([], "m1")).toBeUndefined();
    expect(lastPaid([po({})], "other")).toBeUndefined();
  });
  it("ignores draft and cancelled orders", () => {
    expect(lastPaid([po({ status: "cancelled" }), po({ status: "draft", number: "PO-2" })], "m1")).toBeUndefined();
  });
  it("takes the latest order and converts to rupees", () => {
    const got = lastPaid([po({}), po({ number: "PO-2", orderDate: "2026-11-01", fxRate: 83.5, lines: [{ materialId: "m1", rate: 6 }] }), po({ number: "PO-3", orderDate: "2026-12-01", status: "cancelled" })], "m1");
    expect(got).toEqual({ rateInr: 501, poNumber: "PO-2", date: "2026-11-01" });
  });
  it("pctVsLastPaid is a whole percent, 0 when the same", () => {
    expect(pctVsLastPaid(110, 100)).toBe(10);
    expect(pctVsLastPaid(90, 100)).toBe(-10);
    expect(pctVsLastPaid(100, 100)).toBe(0);
  });
});
