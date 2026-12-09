import { describe, expect, it } from "vitest";

import type { Actor } from "./requisition";
import {
  RFQ_STATUSES,
  SupplierQuoteSchema,
  awardRfq,
  cancelRfq,
  compareQuotes,
  quoteTotals,
  recordQuote,
  sendRfq,
  type Rfq,
  type SupplierQuote,
} from "./quote-request";

const user = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: `Name ${role}`, role });
const AT = "2026-12-10T10:00:00.000Z";
const ctx = (u: Actor) => ({ user: u, at: AT });
const sourcing = ctx(user("sourcing"));
const founder = ctx(user("founder"));

const quote = (supplierId: string, rates: Record<string, number>, over: Partial<SupplierQuote> = {}): SupplierQuote => ({
  supplierId,
  receivedAt: "2026-12-09",
  currency: "INR",
  fxToInr: 1,
  leadTimeDays: 20,
  validUntil: "2027-01-31",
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
    { id: "l1", description: "Jersey", qty: 10, uom: "kg" },
    { id: "l2", description: "Rib", qty: 5, uom: "kg" },
  ],
  quotes: [],
  status: "draft",
  history: [],
  ...over,
});

describe("transitions draft → sent → quotes-in → awarded | cancelled", () => {
  it("walks the whole happy path and logs every step", () => {
    let r = rfq();
    const sent = sendRfq(r, sourcing);
    expect(sent.ok && sent.patch.status).toBe("sent");
    if (!sent.ok) return;
    r = { ...r, ...sent.patch };
    const rec = recordQuote(r, quote("a", { l1: 100, l2: 50 }), "A", sourcing);
    expect(rec.ok && rec.patch.status).toBe("quotes-in");
    if (!rec.ok) return;
    r = { ...r, ...rec.patch };
    const aw = awardRfq(r, "a", "A", sourcing);
    expect(aw.ok && aw.patch.status).toBe("awarded");
    if (!aw.ok) return;
    expect(aw.patch.history).toHaveLength(3);
  });

  it.each(["sent", "quotes-in", "awarded", "cancelled"] as const)("send is refused from %s", (status) => {
    expect(sendRfq(rfq({ status }), sourcing).ok).toBe(false);
  });

  it("send needs at least one supplier, and a buyer", () => {
    expect(sendRfq(rfq({ supplierIds: [] }), sourcing).ok).toBe(false);
    expect(sendRfq(rfq(), ctx(user("designer"))).ok).toBe(false);
  });

  it("send to one supplier reads in the singular", () => {
    const r = sendRfq(rfq({ supplierIds: ["a"] }), founder);
    expect(r.ok && r.patch.history?.at(-1)?.text).toMatch(/1 supplier\./);
  });

  it.each(["draft", "sent", "quotes-in"] as const)("cancel is allowed from %s", (status) => {
    const r = cancelRfq(rfq({ status }), sourcing);
    expect(r.ok && r.patch.status).toBe("cancelled");
  });

  it.each(["awarded", "cancelled"] as const)("cancel is refused from %s", (status) => {
    expect(cancelRfq(rfq({ status }), sourcing).ok).toBe(false);
  });

  it.each(["designer", "qc", "finance", "warehouse"] as const)("%s cannot send, record, award or cancel", (role) => {
    const c = ctx(user(role));
    const withQuote = rfq({ status: "quotes-in", quotes: [quote("a", { l1: 1, l2: 1 })] });
    expect(sendRfq(rfq(), c).ok).toBe(false);
    expect(recordQuote(rfq({ status: "sent" }), quote("a", { l1: 1 }), "A", c).ok).toBe(false);
    expect(awardRfq(withQuote, "a", "A", c).ok).toBe(false);
    expect(cancelRfq(rfq(), c).ok).toBe(false);
  });

  it("only the five statuses exist", () => {
    expect([...RFQ_STATUSES]).toEqual(["draft", "sent", "quotes-in", "awarded", "cancelled"]);
  });
});

describe("recording a quote", () => {
  const sent = rfq({ status: "sent" });

  it("refuses a supplier that was not invited", () => {
    const r = recordQuote(sent, quote("zz", { l1: 1, l2: 1 }), "ZZ", sourcing);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/not asked/);
  });

  it.each(["draft", "awarded", "cancelled"] as const)("is refused on a %s request", (status) => {
    expect(recordQuote(rfq({ status }), quote("a", { l1: 1 }), "A", sourcing).ok).toBe(false);
  });

  it("refuses a quote with no rates, or a rate for a line not on the request", () => {
    expect(recordQuote(sent, quote("a", {}), "A", sourcing).ok).toBe(false);
    expect(recordQuote(sent, quote("a", { l1: 1, l9: 1 }), "A", sourcing).ok).toBe(false);
  });

  it("a second quote from the same supplier replaces the first; others stay", () => {
    const r0 = rfq({ status: "quotes-in", quotes: [quote("a", { l1: 1 }), quote("b", { l1: 2 })] });
    const r = recordQuote(r0, quote("a", { l1: 3, l2: 3 }), "A", sourcing);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.quotes).toHaveLength(2);
    expect(r.patch.quotes?.find((q) => q.supplierId === "a")?.rates).toEqual({ l1: 3, l2: 3 });
    expect(r.patch.status).toBe("quotes-in");
  });

  it("a partial quote is recorded and says how many lines it covers", () => {
    const r = recordQuote(sent, quote("a", { l2: 5 }), "A", sourcing);
    expect(r.ok && r.patch.history?.at(-1)?.text).toMatch(/1 of 2 lines/);
  });
});

describe("compare: cheapest per line and overall", () => {
  it("marks the cheapest per line, which can differ by line", () => {
    const c = compareQuotes(rfq({ quotes: [quote("a", { l1: 100, l2: 60 }), quote("b", { l1: 90, l2: 70 })] }));
    expect(c.cheapestByLine).toEqual({ l1: ["b"], l2: ["a"] });
    // a: 1000 + 300 = 1300; b: 900 + 350 = 1250
    expect(c.cheapestOverall).toEqual(["b"]);
  });

  it("a three-way tie marks every tied supplier, on a line and overall", () => {
    const c = compareQuotes(rfq({ quotes: [quote("a", { l1: 5, l2: 5 }), quote("b", { l1: 5, l2: 5 }), quote("c", { l1: 5, l2: 5 })] }));
    expect(c.cheapestByLine.l1.sort()).toEqual(["a", "b", "c"]);
    expect(c.cheapestOverall.sort()).toEqual(["a", "b", "c"]);
  });

  it("a tie on one line only marks the tied ones, not the dearer third", () => {
    const c = compareQuotes(rfq({ quotes: [quote("a", { l1: 5, l2: 9 }), quote("b", { l1: 5, l2: 8 }), quote("c", { l1: 6, l2: 1 })] }));
    expect(c.cheapestByLine.l1.sort()).toEqual(["a", "b"]);
    expect(c.cheapestByLine.l2).toEqual(["c"]);
  });

  it("a missing rate cannot win that line, even though 'nothing' would look cheapest", () => {
    const c = compareQuotes(rfq({ quotes: [quote("a", { l1: 1 }), quote("b", { l1: 100, l2: 100 })] }));
    expect(c.cheapestByLine.l1).toEqual(["a"]);
    expect(c.cheapestByLine.l2).toEqual(["b"]);
  });

  it("a quote missing a line is excluded from the overall even when its partial total is lower", () => {
    const c = compareQuotes(rfq({ quotes: [quote("a", { l1: 1 }), quote("b", { l1: 100, l2: 100 })] }));
    expect(c.cheapestOverall).toEqual(["b"]);
    expect(c.totals.find((t) => t.supplierId === "a")?.totalInr).toBeNull();
  });

  it("all rates missing on a line: nobody wins it, and nobody wins overall", () => {
    const c = compareQuotes(rfq({ quotes: [quote("a", { l1: 1 }), quote("b", { l1: 2 })] }));
    expect(c.cheapestByLine.l2).toEqual([]);
    expect(c.cheapestOverall).toEqual([]);
  });

  it("no quotes at all: every line is empty and nobody wins", () => {
    const c = compareQuotes(rfq());
    expect(c.totals).toEqual([]);
    expect(c.cheapestByLine).toEqual({ l1: [], l2: [] });
    expect(c.cheapestOverall).toEqual([]);
  });

  it("a single complete quote wins everything", () => {
    const c = compareQuotes(rfq({ quotes: [quote("a", { l1: 1, l2: 1 })] }));
    expect(c.cheapestByLine).toEqual({ l1: ["a"], l2: ["a"] });
    expect(c.cheapestOverall).toEqual(["a"]);
  });
});

describe("compare across currencies, in rupees via fx", () => {
  const oneLine = { lines: [{ id: "l1", description: "Jersey", qty: 100, uom: "kg" as const }] };

  it("a smaller number in a stronger currency can still be dearer in rupees", () => {
    // USD 6.1 × 83.6 = ₹509.96 per kg; INR 505 per kg
    const c = compareQuotes(rfq({ ...oneLine, quotes: [quote("usd", { l1: 6.1 }, { currency: "USD", fxToInr: 83.6 }), quote("inr", { l1: 505 })] }));
    expect(c.cheapestByLine.l1).toEqual(["inr"]);
    expect(c.totals.find((t) => t.supplierId === "usd")?.lineInr.l1).toBeCloseTo(50996, 2);
  });

  it("the same rupee price in two currencies is a tie", () => {
    const c = compareQuotes(rfq({ ...oneLine, quotes: [quote("usd", { l1: 1 }, { currency: "USD", fxToInr: 83.6 }), quote("inr", { l1: 83.6 })] }));
    expect(c.cheapestByLine.l1.sort()).toEqual(["inr", "usd"]);
    expect(c.cheapestOverall.sort()).toEqual(["inr", "usd"]);
  });

  it("three currencies: picks the lowest in rupees", () => {
    const c = compareQuotes(
      rfq({
        ...oneLine,
        quotes: [
          quote("eur", { l1: 5 }, { currency: "EUR", fxToInr: 90 }), // ₹450
          quote("usd", { l1: 5.5 }, { currency: "USD", fxToInr: 83 }), // ₹456.5
          quote("inr", { l1: 451 }),
        ],
      }),
    );
    expect(c.cheapestOverall).toEqual(["eur"]);
  });

  it("totals are in rupees with paise precision", () => {
    const [t] = quoteTotals(rfq({ ...oneLine, quotes: [quote("usd", { l1: 0.333 }, { currency: "USD", fxToInr: 83.6 })] }));
    expect(t.totalInr).toBe(2783.88);
  });
});

describe("award", () => {
  const ready = rfq({
    status: "quotes-in",
    quotes: [quote("a", { l1: 10, l2: 10 }), quote("b", { l1: 1 })],
  });

  it("needs a quote that covers every line", () => {
    const r = awardRfq(ready, "b", "B", sourcing);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/every line/);
  });

  it("refuses an invited supplier who has not quoted, and a stranger", () => {
    expect(awardRfq(ready, "c", "C", sourcing).ok).toBe(false);
    expect(awardRfq(ready, "zz", "ZZ", sourcing).ok).toBe(false);
  });

  it("may award a complete quote that is not the cheapest", () => {
    const r0 = rfq({ status: "quotes-in", quotes: [quote("a", { l1: 10, l2: 10 }), quote("b", { l1: 1, l2: 1 })] });
    const r = awardRfq(r0, "a", "A", founder, "Better lead time");
    expect(r.ok && r.patch).toMatchObject({ awardedSupplierId: "a", comparisonNote: "Better lead time" });
  });

  it("awarding twice is refused", () => {
    const first = awardRfq(ready, "a", "A", sourcing);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const after = { ...ready, ...first.patch };
    expect(awardRfq(after, "a", "A", sourcing).ok).toBe(false);
  });

  it.each(["draft", "sent", "cancelled"] as const)("is refused on a %s request", (status) => {
    expect(awardRfq({ ...ready, status }, "a", "A", sourcing).ok).toBe(false);
  });

  it("a whitespace note is not kept", () => {
    const r = awardRfq(ready, "a", "A", sourcing, "   ");
    expect(r.ok).toBe(true);
    if (r.ok) expect("comparisonNote" in r.patch).toBe(false);
  });
});

describe("supplier quote fields", () => {
  const parse = (over: Partial<SupplierQuote>) => SupplierQuoteSchema.safeParse(quote("a", { l1: 1 }, over)).success;
  it("lead time 0 is fine, below 0 or fractional is refused", () => {
    expect(parse({ leadTimeDays: 0 })).toBe(true);
    expect(parse({ leadTimeDays: -1 })).toBe(false);
    expect(parse({ leadTimeDays: 1.5 })).toBe(false);
  });
  it("rates and fx must be above zero", () => {
    expect(SupplierQuoteSchema.safeParse(quote("a", { l1: 0 })).success).toBe(false);
    expect(SupplierQuoteSchema.safeParse(quote("a", { l1: -2 })).success).toBe(false);
    expect(parse({ fxToInr: 0 })).toBe(false);
  });
  it("currency is three capital letters", () => {
    expect(parse({ currency: "usd" })).toBe(false);
    expect(parse({ currency: "US" })).toBe(false);
  });
});
