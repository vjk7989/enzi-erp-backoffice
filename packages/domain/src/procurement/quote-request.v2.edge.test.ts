import { afterEach, describe, expect, it, vi } from "vitest";

import {
  awardByLine,
  awardRfq,
  compareQuotes,
  defaultPicks,
  isExpired,
  isLateQuote,
  lastPaid,
  pctVsLastPaid,
  type Rfq,
  type SupplierQuote,
} from "./quote-request";
import type { Actor } from "./requisition";

const user = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const ctx = (role: Actor["role"] = "sourcing") => ({ user: user(role), at: "2026-12-10T10:00:00.000Z" });
const name = (id: string) => `Supplier ${id.toUpperCase()}`;
const TODAY = "2026-12-10";
const YESTERDAY = "2026-12-09";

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

/** Three lines; A (INR) is cheapest on l1 and l3, B (USD) on l2 and fastest. */
const rfq = (over: Partial<Rfq> = {}): Rfq => ({
  id: "q1",
  createdAt: "t",
  updatedAt: "t",
  number: "RFQ-000009",
  title: "Hoodie run",
  dueDate: "2026-12-20",
  supplierIds: ["a", "b"],
  lines: [
    { id: "l1", description: "Terry", qty: 100, uom: "kg", materialId: "m1" },
    { id: "l2", description: "Rib", qty: 50, uom: "kg", materialId: "m2" },
    { id: "l3", description: "Tape", qty: 10, uom: "m", materialId: "m3" },
  ],
  quotes: [
    quote("a", { l1: 10, l2: 20, l3: 1 }),
    quote("b", { l1: 0.2, l2: 0.1, l3: 0.5 }, { currency: "USD", fxToInr: 80, leadTimeDays: 7 }),
  ],
  status: "quotes-in",
  history: [],
  ...over,
});
// In rupees: A = 1000 / 1000 / 10; B = 1600 / 400 / 400.

afterEach(() => vi.useRealTimers());

describe("edge: per-line award groups", () => {
  it("3 lines across 2 suppliers make exactly 2 groups, each with only its own lines in RFQ order", () => {
    const r = awardByLine(rfq(), { l1: "a", l2: "b", l3: "a" }, {}, name, ctx(), undefined, TODAY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.groups).toHaveLength(2);
    expect(r.patch.groups.map((g) => [g.supplierId, g.lineIds])).toEqual([
      ["a", ["l1", "l3"]],
      ["b", ["l2"]],
    ]);
    expect(r.patch.awards).toEqual({ l1: "a", l2: "b", l3: "a" });
    expect(r.patch.status).toBe("awarded");
    // Two winners: no single awarded supplier.
    expect(r.patch.awardedSupplierId).toBeUndefined();
    expect(r.patch.history?.at(-1)?.text).toContain("Supplier A, Supplier B");
  });

  it("all lines to one supplier make 1 group and set the awarded supplier", () => {
    const r = awardByLine(rfq(), { l1: "b", l2: "b", l3: "b" }, {}, name, ctx(), undefined, TODAY);
    expect(r.ok && r.patch.groups).toEqual([{ supplierId: "b", lineIds: ["l1", "l2", "l3"], why: "Chosen because it was the fastest valid quote." }]);
    expect(r.ok && r.patch.awardedSupplierId).toBe("b");
  });

  it("a line nobody quoted cannot be awarded, and the message names that line", () => {
    const r = rfq({ lines: [...rfq().lines, { id: "l4", description: "Drawcord", qty: 5, uom: "m" }] });
    const got = awardByLine(r, { l1: "a", l2: "b", l3: "a" }, {}, name, ctx(), "x", TODAY);
    expect(got.ok).toBe(false);
    expect(!got.ok && got.error).toContain('"Drawcord"');
    // Forcing a pick for it does not help: the supplier never quoted it.
    const forced = awardByLine(r, { l1: "a", l2: "b", l3: "a", l4: "a" }, {}, name, ctx(), "x", TODAY);
    expect(!forced.ok && forced.error).toContain('"Drawcord"');
  });

  it("a pick for a supplier that sent no quote at all is refused", () => {
    expect(awardByLine(rfq(), { l1: "zz", l2: "b", l3: "a" }, {}, name, ctx(), "x", TODAY)).toMatchObject({ ok: false });
  });

  it("empty picks are refused (no line has a supplier)", () => {
    expect(awardByLine(rfq(), {}, {}, name, ctx(), "x", TODAY)).toMatchObject({ ok: false });
  });

  it("awarding twice is refused: an awarded request is no longer quotes-in", () => {
    const first = awardByLine(rfq(), { l1: "a", l2: "b", l3: "a" }, {}, name, ctx(), undefined, TODAY);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const { groups: _g, ...patch } = first.patch;
    const awarded = { ...rfq(), ...patch } as Rfq;
    expect(awardByLine(awarded, { l1: "a", l2: "b", l3: "a" }, {}, name, ctx(), undefined, TODAY)).toEqual({
      ok: false,
      error: "Only a request with quotes in can be awarded.",
    });
    expect(awardRfq(awarded, "a", "A", ctx(), undefined, TODAY)).toMatchObject({ ok: false });
  });

  it.each(["draft", "sent", "cancelled"] as const)("a %s request cannot be awarded by line", (status) => {
    expect(awardByLine(rfq({ status }), { l1: "a", l2: "b", l3: "a" }, {}, name, ctx(), "x", TODAY)).toMatchObject({ ok: false });
  });

  it.each(["designer", "qc", "finance", "warehouse", "auditor"] as const)("%s (no quote.award) is refused", (role) => {
    expect(awardByLine(rfq(), { l1: "a", l2: "b", l3: "a" }, {}, name, ctx(role), "x", TODAY)).toEqual({
      ok: false,
      error: "Only sourcing or the founder can do that.",
    });
  });

  it("the founder may award by line", () => {
    expect(awardByLine(rfq(), { l1: "a", l2: "b", l3: "a" }, {}, name, ctx("founder"), undefined, TODAY)).toMatchObject({ ok: true });
  });
});

describe("edge: reject reasons", () => {
  const two = () => rfq({ supplierIds: ["a", "b", "c"], quotes: [...rfq().quotes, quote("c", { l1: 50 }, { leadTimeDays: 30 })] });

  it("each losing supplier keeps its own trimmed reason", () => {
    const r = awardByLine(two(), { l1: "a", l2: "a", l3: "a" }, { b: " Too far away ", c: "Only one line" }, name, ctx(), "Local mill", TODAY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const reason = (id: string) => r.patch.quotes?.find((q) => q.supplierId === id)?.rejectReason;
    expect(reason("b")).toBe("Too far away");
    expect(reason("c")).toBe("Only one line");
    expect(reason("a")).toBeUndefined();
  });

  it("a blank or whitespace-only reason is allowed and saves nothing", () => {
    const r = awardByLine(two(), { l1: "a", l2: "a", l3: "a" }, { b: "", c: "   " }, name, ctx(), "Local mill", TODAY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const q of r.patch.quotes ?? []) expect(q.rejectReason).toBeUndefined();
  });

  it("a reason for a supplier who won any line is not saved", () => {
    const r = awardByLine(two(), { l1: "a", l2: "b", l3: "a" }, { b: "should not stick" }, name, ctx(), undefined, TODAY);
    expect(r.ok && r.patch.quotes?.find((q) => q.supplierId === "b")?.rejectReason).toBeUndefined();
  });

  it("a reason for a supplier with no quote is ignored and adds no quote", () => {
    const r = awardByLine(two(), { l1: "a", l2: "a", l3: "a" }, { zz: "never quoted" }, name, ctx(), "x", TODAY);
    expect(r.ok && r.patch.quotes?.map((q) => q.supplierId)).toEqual(["a", "b", "c"]);
  });

  it("every quote's prices survive the award untouched", () => {
    const r = awardByLine(two(), { l1: "a", l2: "a", l3: "a" }, { b: "no" }, name, ctx(), "x", TODAY);
    expect(r.ok && r.patch.quotes?.map((q) => q.rates)).toEqual(two().quotes.map((q) => q.rates));
  });
});

describe("edge: why this supplier", () => {
  it("a typed note wins over cheapest: the sentence is the note, trimmed", () => {
    const r = awardByLine(rfq(), { l1: "a", l2: "b", l3: "a" }, {}, name, ctx(), "  Known for quality  ", TODAY);
    expect(r.ok && r.patch.groups.map((g) => g.why)).toEqual(["Chosen: Known for quality", "Chosen: Known for quality"]);
    expect(r.ok && r.patch.comparisonNote).toBe("Known for quality");
  });

  it("without a note, cheapest on every line of its group gives the cheapest sentence", () => {
    const r = awardByLine(rfq(), { l1: "a", l2: "b", l3: "a" }, {}, name, ctx(), undefined, TODAY);
    expect(r.ok && r.patch.groups.find((g) => g.supplierId === "a")?.why).toBe("Chosen because it was the cheapest valid quote.");
    // B is cheapest on l2 and also fastest: cheapest is the sentence used.
    expect(r.ok && r.patch.groups.find((g) => g.supplierId === "b")?.why).toBe("Chosen because it was the cheapest valid quote.");
  });

  it("without a note, the fastest valid quote is allowed even when dearer", () => {
    const r = awardByLine(rfq(), { l1: "b", l2: "b", l3: "a" }, {}, name, ctx(), undefined, TODAY);
    expect(r.ok && r.patch.groups.find((g) => g.supplierId === "b")?.why).toBe("Chosen because it was the fastest valid quote.");
  });

  it("neither cheapest nor fastest and no note: refused with the supplier named", () => {
    const got = awardByLine(rfq(), { l1: "a", l2: "a", l3: "a" }, {}, name, ctx(), undefined, TODAY);
    expect(got).toEqual({ ok: false, error: "Say why Supplier A was chosen when they are neither the cheapest nor the fastest." });
  });

  it("a whitespace-only note counts as no note", () => {
    expect(awardByLine(rfq(), { l1: "a", l2: "a", l3: "a" }, {}, name, ctx(), "   ", TODAY)).toMatchObject({ ok: false });
  });

  it("cheapest on some but not all of its lines is not 'cheapest'", () => {
    // A is cheapest on l1 and l3 but not l2; B is faster, so A needs a note.
    expect(awardByLine(rfq(), { l1: "a", l2: "a", l3: "a" }, {}, name, ctx(), undefined, TODAY).ok).toBe(false);
  });

  it("a tie for cheapest counts as cheapest for both", () => {
    const tied = rfq({ quotes: [quote("a", { l1: 10, l2: 20, l3: 1 }), quote("b", { l1: 10, l2: 30, l3: 2 }, { leadTimeDays: 30 })] });
    const r = awardByLine(tied, { l1: "b", l2: "a", l3: "a" }, {}, name, ctx(), undefined, TODAY);
    expect(r.ok && r.patch.groups.find((g) => g.supplierId === "b")?.why).toBe("Chosen because it was the cheapest valid quote.");
  });

  it("a tie on lead time counts as fastest", () => {
    const tied = rfq({ quotes: [quote("a", { l1: 10, l2: 20, l3: 1 }, { leadTimeDays: 7 }), quote("b", { l1: 5, l2: 5, l3: 0.5 }, { leadTimeDays: 7 })] });
    const r = awardByLine(tied, { l1: "a", l2: "a", l3: "a" }, {}, name, ctx(), undefined, TODAY);
    expect(r.ok && r.patch.groups[0].why).toBe("Chosen because it was the fastest valid quote.");
  });

  it("an expired quote does not count when deciding cheapest or fastest", () => {
    const r = rfq({
      quotes: [quote("a", { l1: 10, l2: 20, l3: 1 }), quote("b", { l1: 1, l2: 1, l3: 0.1 }, { leadTimeDays: 1, validUntil: YESTERDAY })],
    });
    const got = awardByLine(r, { l1: "a", l2: "a", l3: "a" }, {}, name, ctx(), undefined, TODAY);
    expect(got.ok && got.patch.groups[0].why).toBe("Chosen because it was the cheapest valid quote.");
  });
});

describe("edge: expiry at the day boundary", () => {
  it("validUntil today is valid, yesterday is expired, tomorrow is valid", () => {
    expect(isExpired({ validUntil: TODAY }, TODAY)).toBe(false);
    expect(isExpired({ validUntil: YESTERDAY }, TODAY)).toBe(true);
    expect(isExpired({ validUntil: "2026-12-11" }, TODAY)).toBe(false);
  });

  it("across a month and year end", () => {
    expect(isExpired({ validUntil: "2026-12-31" }, "2027-01-01")).toBe(true);
    expect(isExpired({ validUntil: "2027-01-01" }, "2027-01-01")).toBe(false);
  });

  it("the default 'today' is the local calendar date: valid at 23:59 local, expired at 00:00 local", () => {
    const r = rfq({ quotes: [quote("a", { l1: 10, l2: 20, l3: 1 }, { validUntil: TODAY })] });
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 23, 59, 59) });
    expect(compareQuotes(r).cheapestOverall).toEqual(["a"]);
    expect(defaultPicks(r)).toEqual({ l1: "a", l2: "a", l3: "a" });
    vi.setSystemTime(new Date(2026, 11, 11, 0, 0, 0));
    expect(compareQuotes(r).cheapestOverall).toEqual([]);
    expect(defaultPicks(r)).toEqual({});
    expect(awardRfq(r, "a", "A", ctx())).toEqual({ ok: false, error: "That quote has expired, so it cannot be awarded." });
  });

  it("an expired quote cannot be picked for a line, and the message names the supplier and line", () => {
    const r = rfq({ quotes: [quote("a", { l1: 10, l2: 20, l3: 1 }), quote("b", { l1: 1, l2: 1, l3: 1 }, { validUntil: YESTERDAY })] });
    const got = awardByLine(r, { l1: "b", l2: "a", l3: "a" }, {}, name, ctx(), "because", TODAY);
    expect(got).toEqual({ ok: false, error: `Supplier B's quote has expired, so it cannot win "Terry".` });
  });

  it("an expired quote is left out of cheapest by line and overall even when cheaper", () => {
    const r = rfq({ quotes: [quote("a", { l1: 10, l2: 20, l3: 1 }), quote("b", { l1: 1, l2: 1, l3: 1 }, { validUntil: YESTERDAY })] });
    const cmp = compareQuotes(r, TODAY);
    expect(cmp.cheapestByLine).toEqual({ l1: ["a"], l2: ["a"], l3: ["a"] });
    expect(cmp.cheapestOverall).toEqual(["a"]);
    // Its totals are still shown.
    expect(cmp.totals.find((t) => t.supplierId === "b")?.totalInr).toBe(160);
  });

  it("all quotes for a line expired: no cheapest, no default pick, and the line cannot be awarded", () => {
    const r = rfq({
      quotes: [
        quote("a", { l1: 10, l2: 20 }),
        quote("b", { l1: 1, l3: 1 }, { validUntil: YESTERDAY }),
        quote("c", { l3: 2 }, { validUntil: "2026-11-01" }),
      ],
    });
    const cmp = compareQuotes(r, TODAY);
    expect(cmp.cheapestByLine.l3).toEqual([]);
    expect(defaultPicks(r, TODAY)).toEqual({ l1: "a", l2: "a" });
    expect(awardByLine(r, defaultPicks(r, TODAY), {}, name, ctx(), "x", TODAY)).toEqual({ ok: false, error: 'Choose a supplier that quoted "Tape".' });
    expect(awardByLine(r, { l1: "a", l2: "a", l3: "b" }, {}, name, ctx(), "x", TODAY)).toMatchObject({ ok: false });
  });

  it("whole-quote award: valid today, refused when it expired yesterday", () => {
    const one = (validUntil: string) => rfq({ quotes: [quote("a", { l1: 10, l2: 20, l3: 1 }, { validUntil })] });
    expect(awardRfq(one(TODAY), "a", "A", ctx(), undefined, TODAY)).toMatchObject({ ok: true });
    expect(awardRfq(one(YESTERDAY), "a", "A", ctx(), undefined, TODAY)).toMatchObject({ ok: false });
  });
});

describe("edge: late quotes", () => {
  const r = { dueDate: "2026-12-20" };
  it("received on the due date is not late; the day after is late; the day before is not", () => {
    expect(isLateQuote(r, { receivedAt: "2026-12-20" })).toBe(false);
    expect(isLateQuote(r, { receivedAt: "2026-12-21" })).toBe(true);
    expect(isLateQuote(r, { receivedAt: "2026-12-19" })).toBe(false);
  });

  it("across a year end", () => {
    expect(isLateQuote({ dueDate: "2026-12-31" }, { receivedAt: "2027-01-01" })).toBe(true);
  });

  it("a request without a due date (legacy data) never marks a quote late and does not throw", () => {
    expect(() => isLateQuote({ dueDate: undefined as unknown as string }, { receivedAt: "2026-12-21" })).not.toThrow();
    expect(isLateQuote({ dueDate: undefined as unknown as string }, { receivedAt: "2026-12-21" })).toBe(false);
  });
});

describe("edge: lastPaid", () => {
  type P = Parameters<typeof lastPaid>[0][number];
  const po = (over: Partial<P> & { rate?: number; materialId?: string } = {}): P => {
    const { rate = 100, materialId = "m1", ...rest } = over;
    return {
      number: "PO-1",
      status: "sent",
      orderDate: "2026-10-01",
      fxRate: 1,
      lines: [{ materialId, rate } as P["lines"][number]],
      ...rest,
    };
  };

  it("no history at all, and history for other materials only, give nothing", () => {
    expect(lastPaid([], "m1")).toBeUndefined();
    expect(lastPaid([po({ materialId: "m2" })], "m1")).toBeUndefined();
  });

  it("only draft or cancelled orders give nothing", () => {
    expect(lastPaid([po({ status: "draft" }), po({ status: "cancelled" })], "m1")).toBeUndefined();
  });

  it.each(["sent", "confirmed", "in-production", "shipped", "partly-received", "received", "closed"] as const)(
    "a %s order counts as paid",
    (status) => {
      expect(lastPaid([po({ status })], "m1")?.rateInr).toBe(100);
    },
  );

  it("a newer draft or cancelled order does not replace an older committed one", () => {
    const got = lastPaid(
      [po({ number: "PO-OLD", orderDate: "2026-01-01", rate: 90 }), po({ number: "PO-D", status: "draft", orderDate: "2026-12-01", rate: 1 }), po({ number: "PO-C", status: "cancelled", orderDate: "2026-12-02", rate: 2 })],
      "m1",
    );
    expect(got).toEqual({ rateInr: 90, poNumber: "PO-OLD", date: "2026-01-01" });
  });

  it("the latest order date wins whatever the list order", () => {
    const newer = po({ number: "PO-NEW", orderDate: "2026-11-01", rate: 120 });
    const older = po({ number: "PO-OLD", orderDate: "2026-09-01", rate: 80 });
    expect(lastPaid([newer, older], "m1")?.poNumber).toBe("PO-NEW");
    expect(lastPaid([older, newer], "m1")?.poNumber).toBe("PO-NEW");
  });

  it("tie rule: on the same order date, the order listed last wins", () => {
    const x = po({ number: "PO-X", orderDate: "2026-11-01", rate: 120 });
    const y = po({ number: "PO-Y", orderDate: "2026-11-01", rate: 130 });
    expect(lastPaid([x, y], "m1")?.poNumber).toBe("PO-Y");
    expect(lastPaid([y, x], "m1")?.poNumber).toBe("PO-X");
  });

  it("converts the quote currency to rupees at the order's own rate, rounded to the paisa", () => {
    expect(lastPaid([po({ fxRate: 83.6, rate: 6.1 })], "m1")?.rateInr).toBe(509.96);
    expect(lastPaid([po({ fxRate: 90.4, rate: 31 })], "m1")?.rateInr).toBe(2802.4);
    expect(lastPaid([po({ fxRate: 83.333, rate: 1.005 })], "m1")?.rateInr).toBe(83.75);
  });

  it("the order's line for the material is used when the order has several lines", () => {
    const multi = { ...po(), lines: [{ materialId: "m2", rate: 999 }, { materialId: "m1", rate: 42 }] } as P;
    expect(lastPaid([multi], "m1")?.rateInr).toBe(42);
  });

  it("last paid 0: the percentage against it is never Infinity or NaN (no division by zero)", () => {
    const paid = lastPaid([po({ rate: 0 })], "m1");
    // Either a zero rate is not treated as a last-paid price, or the percentage copes with it.
    if (paid) {
      expect(Number.isFinite(pctVsLastPaid(100, paid.rateInr))).toBe(true);
      expect(Number.isNaN(pctVsLastPaid(0, paid.rateInr))).toBe(false);
    }
  });
});

describe("edge: pctVsLastPaid", () => {
  it("exactly equal is 0 (shown as 'same as last')", () => {
    expect(pctVsLastPaid(509.96, 509.96) === 0).toBe(true);
    expect(pctVsLastPaid(0.1 + 0.2, 0.3) === 0).toBe(true);
  });

  it("rounds to a whole percent", () => {
    expect(pctVsLastPaid(104.9, 100)).toBe(5);
    expect(pctVsLastPaid(104.4, 100)).toBe(4);
    expect(pctVsLastPaid(95.1, 100)).toBe(-5);
    expect(pctVsLastPaid(200, 100)).toBe(100);
    expect(pctVsLastPaid(0, 100)).toBe(-100);
  });

  it("a difference under half a percent rounds to 0 (the code's rule: 0 means the same)", () => {
    expect(pctVsLastPaid(100.4, 100) === 0).toBe(true);
    expect(pctVsLastPaid(99.6, 100) === 0).toBe(true);
  });

  it("half a percent rounds the same way up and down (symmetric)", () => {
    expect(pctVsLastPaid(201, 200)).toBe(1);
    expect(pctVsLastPaid(199, 200)).toBe(-1);
  });
});
