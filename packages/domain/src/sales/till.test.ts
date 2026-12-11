import { describe, expect, it } from "vitest";
import { closeSession, expectedAmounts, openSession, reviewSession } from "./till";

const open = (r: ReturnType<typeof openSession>) => {
  if (!r.ok) throw new Error(r.error);
  return r.session;
};
const s = open(openSession([], { id: "ts1", storeId: "st1", at: "t", by: "A", float: 1000 }));
const sales = [
  { sessionId: "ts1", tenders: [{ method: "cash" as const, amount: 3000 }], changeGiven: 1 },
  { sessionId: "ts1", tenders: [{ method: "card" as const, amount: 500 }, { method: "points" as const, amount: 100 }], changeGiven: 0 },
  { sessionId: "other", tenders: [{ method: "cash" as const, amount: 9999 }], changeGiven: 0 },
];

describe("till session", () => {
  it("allows one open session per store", () => {
    expect(openSession([s], { id: "ts2", storeId: "st1", at: "t", by: "A", float: 0 }).ok).toBe(false);
    expect(openSession([s], { id: "ts2", storeId: "st2", at: "t", by: "A", float: 0 }).ok).toBe(true);
  });
  it("expects float + cash - change, card, and non-cash totals", () => {
    expect(expectedAmounts(s, sales)).toEqual({ cash: 3999, card: 500, "store-credit": 0, points: 100 });
  });
  it("closes with matching counts, needs a reason for a difference, then review", () => {
    const exact = { cash: 3999, card: 500, "store-credit": 0, points: 100 };
    const c = closeSession(s, sales, { counted: exact, at: "t", by: "A" });
    if (!c.ok) throw new Error(c.error);
    expect(c.session.status).toBe("closed");
    expect(closeSession(s, sales, { counted: { ...exact, cash: 3990 }, at: "t", by: "A" }).ok).toBe(false);
    const d = closeSession(s, sales, { counted: { ...exact, cash: 3990 }, at: "t", by: "A", reason: "short" });
    expect(d.ok && d.session.differenceReason).toBe("short");
    expect(closeSession(c.session, sales, { counted: exact, at: "t", by: "A" }).ok).toBe(false);
    expect(reviewSession(s, "ok", "F").ok).toBe(false);
    const r = reviewSession(c.session, "fine", "F");
    expect(r.ok && r.session.status).toBe("reviewed");
  });
});
