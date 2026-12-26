import { describe, expect, it } from "vitest";
import { addCashMove, cashForBank, cashMoveTotals, closeSession, expectedAmounts, freeCash, openSession, reviewSession, type CashMove } from "./till";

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

describe("till session UPI", () => {
  it("expects UPI as tendered and leaves cash alone", () => {
    const e = expectedAmounts(s, [{ sessionId: "ts1", tenders: [{ method: "cash", amount: 100 }, { method: "upi", amount: 400 }], changeGiven: 0 }]);
    expect(e).toEqual({ cash: 1100, card: 0, upi: 400, "store-credit": 0, points: 0 });
  });
});

describe("till session", () => {
  it("allows one open session per store", () => {
    expect(openSession([s], { id: "ts2", storeId: "st1", at: "t", by: "A", float: 0 }).ok).toBe(false);
    expect(openSession([s], { id: "ts2", storeId: "st2", at: "t", by: "A", float: 0 }).ok).toBe(true);
  });
  it("expects float + cash - change, card, and non-cash totals", () => {
    expect(expectedAmounts(s, sales)).toEqual({ cash: 3999, card: 500, upi: 0, "store-credit": 0, points: 100 });
  });
  it("closes with matching counts, needs a reason for a difference, then review", () => {
    const exact = { cash: 3999, card: 500, upi: 0, "store-credit": 0, points: 100 };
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

describe("cash in and out", () => {
  const till = open(openSession([], { id: "c1", storeId: "st1", at: "t", by: "A", float: 5000 }));
  const cash = [{ sessionId: "c1", tenders: [{ method: "cash" as const, amount: 300 }], changeGiven: 0 }];
  const move = (reason: CashMove["reason"], amount: number, note = "n"): CashMove => ({ at: "t", by: "A", reason, amount, note });
  const error = (r: ReturnType<typeof addCashMove>) => (r.ok ? undefined : r.error);

  it("keeps the float in the till", () => {
    expect(freeCash(till, cash)).toBe(300);
    expect(freeCash(till, [])).toBe(0);
    expect(error(addCashMove(till, cash, move("expense", 301)))).toBe("Only ₹300.00 can be taken out; the float stays in the till.");
    expect(addCashMove(till, cash, move("to-bank", 300)).ok).toBe(true);
  });
  it("refuses a closed till, a bad amount, no note and more coming back than was spent", () => {
    expect(addCashMove({ ...till, status: "closed" }, cash, move("change", 1)).ok).toBe(false);
    for (const n of [0, -1, 1.005, Number.NaN]) expect(addCashMove(till, cash, move("change", n)).ok).toBe(false);
    expect(addCashMove(till, cash, move("change", 1, "  ")).ok).toBe(false);
    expect(addCashMove(till, cash, move("expense-returned", 1)).ok).toBe(false);
  });
  it("puts the movements in the expected cash and in the cash for the bank", () => {
    const s2 = { ...till, cashMoves: [move("change", 1000), move("expense", 350), move("to-bank", 800), move("expense-returned", 50)] };
    expect(expectedAmounts(s2, cash).cash).toBe(5200); // 5000 + 300 + 1000 - 350 - 800 + 50
    expect(cashMoveTotals(s2)).toEqual({ expense: 350, "to-bank": 800, change: 1000, "expense-returned": 50 });
    expect(cashForBank({ ...s2, counted: { cash: 5200, card: 0, upi: 0, "store-credit": 0, points: 0 } })).toBe(0); // 200 + 800 - 1000
  });
});
