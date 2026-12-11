// S3.2.5 edges: till session — open, expected amounts, close with differences, review.
import { describe, expect, it } from "vitest";
import { closeSession, expectedAmounts, openSession, reviewSession, type Amounts, type SessionSale, type TillSession } from "./till";

const opened = (over: Partial<{ id: string; storeId: string; float: number }> = {}, existing: TillSession[] = []): TillSession => {
  const r = openSession(existing, { id: "ts1", storeId: "st1", at: "t0", by: "A", float: 1000, ...over });
  if (!r.ok) throw new Error(r.error);
  return r.session;
};
const zero: Amounts = { cash: 0, card: 0, "store-credit": 0, points: 0 };
const sales: SessionSale[] = [
  { sessionId: "ts1", tenders: [{ method: "cash", amount: 3000 }], changeGiven: 1 },
  { sessionId: "ts1", tenders: [{ method: "card", amount: 500 }, { method: "store-credit", amount: 200 }, { method: "points", amount: 100 }], changeGiven: 0 },
];
const exact: Amounts = { cash: 3999, card: 500, "store-credit": 200, points: 100 };
const close = (s: TillSession, counted: Amounts, reason?: string, list: SessionSale[] = sales) =>
  closeSession(s, list, { counted, at: "t1", by: "B", ...(reason !== undefined ? { reason } : {}) });

describe("openSession (one open session per store)", () => {
  it("opening a second session at the same store is refused; another store is fine", () => {
    const a = opened();
    expect(openSession([a], { id: "ts2", storeId: "st1", at: "t", by: "A", float: 0 })).toEqual({ ok: false, error: "This store already has an open till session" });
    expect(openSession([a], { id: "ts2", storeId: "st2", at: "t", by: "A", float: 0 }).ok).toBe(true);
  });

  it.each(["closed", "reviewed"] as const)("a %s session does not block a new one at the same store", (status) => {
    const a = { ...opened(), status };
    expect(openSession([a], { id: "ts2", storeId: "st1", at: "t", by: "A", float: 0 }).ok).toBe(true);
  });

  it("starts open with the given float and no close fields", () => {
    expect(opened({ float: 0 })).toEqual({ id: "ts1", storeId: "st1", openedAt: "t0", openedBy: "A", float: 0, status: "open" });
  });

  it.each([
    ["negative", -0.01],
    ["3 decimals", 0.001],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
  ])("refuses a %s float", (_, float) => {
    expect(openSession([], { id: "ts1", storeId: "st1", at: "t", by: "A", float }).ok).toBe(false);
  });

  it("does not mutate the session list", () => {
    const list = Object.freeze([opened()]);
    openSession(list, { id: "ts2", storeId: "st2", at: "t", by: "A", float: 10 });
    expect(list).toHaveLength(1);
  });
});

describe("expectedAmounts", () => {
  it("with no sales: cash = float, others 0", () => {
    expect(expectedAmounts(opened({ float: 1500.5 }), [])).toEqual({ ...zero, cash: 1500.5 });
    expect(expectedAmounts(opened({ float: 0 }), [])).toEqual(zero);
  });

  it("cash = float + cash − change; card, credit, points = their totals", () => {
    expect(expectedAmounts(opened(), sales)).toEqual(exact);
  });

  it("ignores other sessions' sales", () => {
    expect(expectedAmounts(opened(), [{ sessionId: "other", tenders: [{ method: "card", amount: 99 }], changeGiven: 5 }])).toEqual({ ...zero, cash: 1000 });
  });

  it("sums paise without float noise", () => {
    const s = opened({ float: 0 });
    const list: SessionSale[] = [
      { sessionId: "ts1", tenders: [{ method: "cash", amount: 0.1 }], changeGiven: 0 },
      { sessionId: "ts1", tenders: [{ method: "cash", amount: 0.2 }, { method: "card", amount: 0.1 }, { method: "card", amount: 0.2 }], changeGiven: 0 },
    ];
    expect(expectedAmounts(s, list)).toEqual({ ...zero, cash: 0.3, card: 0.3 });
  });
});

describe("closeSession", () => {
  it("all differences 0: closes with no reason, no differenceReason, keeps expected and counted", () => {
    const r = close(opened(), exact);
    if (!r.ok) throw new Error(r.error);
    expect(r.session).toMatchObject({ status: "closed", closedAt: "t1", closedBy: "B", counted: exact, expected: exact });
    expect(r.session).not.toHaveProperty("differenceReason");
  });

  it("a reason given with no difference is not stored", () => {
    const r = close(opened(), exact, "just in case");
    expect(r.ok && r.session).not.toHaveProperty("differenceReason");
  });

  it("no sales, counted = float: closes without a reason", () => {
    expect(close(opened(), { ...zero, cash: 1000 }, undefined, []).ok).toBe(true);
  });

  it.each(["cash", "card", "store-credit", "points"] as const)("a 1-paisa difference in %s needs a reason (short or over)", (m) => {
    const s = opened();
    expect(close(s, { ...exact, [m]: exact[m] + 0.01 })).toEqual({ ok: false, error: "Counted and expected differ: give a reason" });
    if (exact[m] > 0) expect(close(s, { ...exact, [m]: exact[m] - 0.01 }).ok).toBe(false);
  });

  it("a whitespace-only reason does not count; a real one is trimmed and stored", () => {
    const s = opened();
    const short = { ...exact, cash: 3799 };
    expect(close(s, short, "   ").ok).toBe(false);
    const r = close(s, short, "  short 200  ");
    if (!r.ok) throw new Error(r.error);
    expect(r.session.differenceReason).toBe("short 200");
    expect(r.session.expected).toEqual(exact);
    expect(r.session.counted).toEqual(short);
  });

  it.each([
    ["negative", -1],
    ["3 decimals", 0.001],
    ["NaN", Number.NaN],
  ])("refuses a %s counted amount", (_, v) => {
    expect(close(opened(), { ...exact, card: v }, "reason").ok).toBe(false);
  });

  it.each(["closed", "reviewed"] as const)("refuses to close a %s session", (status) => {
    expect(close({ ...opened(), status }, exact)).toEqual({ ok: false, error: "Only an open till session can be closed" });
  });

  it("does not mutate the session, the sales or the counted amounts", () => {
    const s = Object.freeze(opened());
    const counted = Object.freeze({ ...exact, cash: 1 });
    const list = Object.freeze(sales.map((x) => Object.freeze({ ...x, tenders: Object.freeze([...x.tenders]) })));
    const r = closeSession(s, list, { counted, at: "t1", by: "B", reason: "x" });
    expect(r.ok).toBe(true);
    expect(s.status).toBe("open");
    expect(r.ok && r.session).not.toBe(s);
  });
});

describe("reviewSession (closed → reviewed by finance)", () => {
  const closed = () => {
    const r = close(opened(), exact);
    if (!r.ok) throw new Error(r.error);
    return r.session;
  };

  it("reviewing an open session is refused", () => {
    expect(reviewSession(opened(), "ok", "F")).toEqual({ ok: false, error: "Only a closed till session can be reviewed" });
  });

  it("reviewing a reviewed session again is refused", () => {
    const r = reviewSession(closed(), "ok", "F");
    if (!r.ok) throw new Error(r.error);
    expect(reviewSession(r.session, "again", "F").ok).toBe(false);
  });

  it.each(["", "   "])("an empty note (%j) is refused", (note) => {
    expect(reviewSession(closed(), note, "F")).toEqual({ ok: false, error: "Write a review note" });
  });

  it("closed → reviewed with a trimmed note and the reviewer, keeping the close data", () => {
    const c = closed();
    const r = reviewSession(Object.freeze(c), "  matched  ", "F");
    if (!r.ok) throw new Error(r.error);
    expect(r.session).toMatchObject({ status: "reviewed", reviewNote: "matched", reviewedBy: "F", counted: exact, expected: exact, closedBy: "B" });
    expect(c.status).toBe("closed");
  });
});
