import { describe, expect, it } from "vitest";

import { awardRfq, cancelRfq, compareQuotes, lastPaid, quoteTotals, recordQuote, RfqSchema, sendRfq, type Rfq, type SupplierQuote } from "./quote-request";
import type { Actor } from "./requisition";

const user = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const ctx = (role: Actor["role"] = "sourcing") => ({ user: user(role), at: "2026-12-10T10:00:00.000Z" });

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
  title: "Jersey for the autumn drop",
  dueDate: "2026-12-20",
  supplierIds: ["a", "b", "c"],
  lines: [
    { id: "l1", description: "Jersey", qty: 100, uom: "kg" },
    { id: "l2", description: "Rib", qty: 50, uom: "kg" },
  ],
  quotes: [],
  status: "draft",
  history: [],
  ...over,
});

describe("compareQuotes", () => {
  it("marks the cheapest per line and overall, in rupees across currencies", () => {
    const r = rfq({
      quotes: [
        quote("a", { l1: 300, l2: 200 }), // 30000 + 10000 = 40000
        quote("b", { l1: 3.5, l2: 2.4 }, { currency: "USD", fxToInr: 83.6 }), // 29260 + 10032 = 39292
        quote("c", { l1: 310, l2: 190 }), // 31000 + 9500 = 40500
      ],
    });
    const c = compareQuotes(r);
    expect(c.cheapestByLine).toEqual({ l1: ["b"], l2: ["c"] });
    expect(c.cheapestOverall).toEqual(["b"]);
    expect(c.totals.find((t) => t.supplierId === "b")?.totalInr).toBeCloseTo(39292, 2);
  });

  it("marks every supplier on a tie", () => {
    const r = rfq({ quotes: [quote("a", { l1: 300, l2: 200 }), quote("b", { l1: 300, l2: 210 }), quote("c", { l1: 301, l2: 200 })] });
    const c = compareQuotes(r);
    expect(c.cheapestByLine.l1).toEqual(["a", "b"]);
    expect(c.cheapestByLine.l2).toEqual(["a", "c"]);
    expect(c.cheapestOverall).toEqual(["a"]);
    const tie = compareQuotes(rfq({ quotes: [quote("a", { l1: 1, l2: 1 }), quote("b", { l1: 1, l2: 1 })] }));
    expect(tie.cheapestOverall).toEqual(["a", "b"]);
  });

  it("ties survive floating point noise (0.1 + 0.2 against 0.3)", () => {
    const r = rfq({
      lines: [{ id: "l1", description: "x", qty: 1, uom: "m" }],
      quotes: [quote("a", { l1: 0.1 + 0.2 }), quote("b", { l1: 0.3 })],
    });
    expect(compareQuotes(r).cheapestByLine.l1).toEqual(["a", "b"]);
  });

  it("a missing rate leaves the line to the others and keeps that quote out of the overall", () => {
    const r = rfq({ quotes: [quote("a", { l1: 100 }), quote("b", { l1: 300, l2: 200 })] });
    const c = compareQuotes(r);
    expect(c.cheapestByLine).toEqual({ l1: ["a"], l2: ["b"] });
    expect(c.totals[0].totalInr).toBeNull();
    expect(c.cheapestOverall).toEqual(["b"]);
  });

  it("nobody quoted a line, or no complete quote: nothing is marked", () => {
    const c = compareQuotes(rfq({ quotes: [quote("a", { l1: 100 })] }));
    expect(c.cheapestByLine.l2).toEqual([]);
    expect(c.cheapestOverall).toEqual([]);
    expect(compareQuotes(rfq())).toEqual({ totals: [], cheapestByLine: { l1: [], l2: [] }, cheapestOverall: [] });
  });

  it("totals ignore rates for lines that are not in the request", () => {
    const t = quoteTotals(rfq({ quotes: [quote("a", { l1: 1, l2: 1, zz: 9 })] }));
    expect(t[0].totalInr).toBe(150);
  });
});

describe("rfq steps", () => {
  it("send needs a draft with suppliers, and a buyer", () => {
    expect(sendRfq(rfq({ supplierIds: [] }), ctx()).ok).toBe(false);
    expect(sendRfq(rfq({ status: "sent" }), ctx()).ok).toBe(false);
    expect(sendRfq(rfq(), ctx("designer")).ok).toBe(false);
    const s = sendRfq(rfq(), ctx());
    expect(s.ok && s.patch.status).toBe("sent");
  });

  it("recording a quote moves to quotes-in, replaces the supplier's earlier quote", () => {
    const sent = rfq({ status: "sent" });
    const one = recordQuote(sent, quote("a", { l1: 1 }), "Alpha", ctx());
    expect(one.ok && one.patch.status).toBe("quotes-in");
    const withOne = rfq({ status: "quotes-in", quotes: one.ok ? one.patch.quotes! : [] });
    const again = recordQuote(withOne, quote("a", { l1: 2, l2: 2 }), "Alpha", ctx());
    expect(again.ok && again.patch.quotes).toHaveLength(1);
    expect(again.ok && again.patch.quotes![0].rates.l1).toBe(2);
  });

  it("refuses a quote from an uninvited supplier, with no usable rate, or on a draft or awarded request", () => {
    expect(recordQuote(rfq({ status: "sent" }), quote("zz", { l1: 1 }), "Z", ctx()).ok).toBe(false);
    expect(recordQuote(rfq({ status: "sent" }), quote("a", {}), "A", ctx()).ok).toBe(false);
    expect(recordQuote(rfq({ status: "sent" }), quote("a", { nope: 1 }), "A", ctx()).ok).toBe(false);
    expect(recordQuote(rfq(), quote("a", { l1: 1 }), "A", ctx()).ok).toBe(false);
    expect(recordQuote(rfq({ status: "awarded" }), quote("a", { l1: 1 }), "A", ctx()).ok).toBe(false);
  });

  it("awards only a complete quote, once, and keeps the note", () => {
    const base = rfq({ status: "quotes-in", quotes: [quote("a", { l1: 1 }), quote("b", { l1: 1, l2: 1 })] });
    expect(awardRfq(base, "a", "A", ctx()).ok).toBe(false);
    expect(awardRfq(base, "c", "C", ctx()).ok).toBe(false);
    expect(awardRfq(base, "b", "B", ctx("designer")).ok).toBe(false);
    const ok = awardRfq(base, "b", "B", ctx("founder"), " Best lead time ");
    expect(ok.ok && ok.patch).toMatchObject({ status: "awarded", awardedSupplierId: "b", comparisonNote: "Best lead time" });
    expect(awardRfq(rfq({ ...base, status: "awarded" }), "b", "B", ctx()).ok).toBe(false);
  });

  it("cancels until awarded", () => {
    expect(cancelRfq(rfq({ status: "sent" }), ctx()).ok).toBe(true);
    expect(cancelRfq(rfq({ status: "awarded" }), ctx()).ok).toBe(false);
    expect(cancelRfq(rfq({ status: "cancelled" }), ctx()).ok).toBe(false);
  });
});

describe("schema", () => {
  it("needs a line and a title", () => {
    expect(RfqSchema.safeParse(rfq()).success).toBe(true);
    expect(RfqSchema.safeParse(rfq({ lines: [] })).success).toBe(false);
    expect(RfqSchema.safeParse(rfq({ title: " " })).success).toBe(false);
  });
});

describe("lastPaid", () => {
  it("a newer order that is waiting for approval never counts as last paid", () => {
    const po = (status: "sent" | "pending-approval", orderDate: string, rate: number, number: string) =>
      ({ status, orderDate, fxRate: 1, number, lines: [{ materialId: "m1", rate }] }) as unknown as Parameters<typeof lastPaid>[0][number];
    const got = lastPaid([po("sent", "2026-11-01", 100, "PO-1"), po("pending-approval", "2026-12-01", 500, "PO-2")], "m1");
    expect(got).toMatchObject({ rateInr: 100, poNumber: "PO-1" });
  });
});
