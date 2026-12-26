// E35.1 edges: the rule for cash in and out of an open till (R1-R3). Expected amounts are worked out by hand.
import { describe, expect, it } from "vitest";
import { addCashMove, cashMoveTotals, expectedAmounts, TILL_CASH_REASONS, type CashMove, type SessionSale, type TillSession } from "./till";

type Reason = CashMove["reason"];
const REASONS = Object.keys(TILL_CASH_REASONS) as Reason[];
const till = (over: Partial<TillSession> = {}): TillSession => ({ id: "s1", storeId: "st1", openedAt: "t0", openedBy: "A", float: 5000, status: "open", ...over });
const cashSale = (amount: number, changeGiven = 0, sessionId = "s1"): SessionSale => ({ sessionId, tenders: [{ method: "cash", amount }], changeGiven });
const move = (reason: Reason, amount: number, note = "n"): CashMove => ({ at: "t1", by: "A", reason, amount, note });
const add = (s: TillSession, sales: readonly SessionSale[], ...moves: CashMove[]): TillSession =>
  moves.reduce((now, m) => {
    const r = addCashMove(now, sales, m);
    if (!r.ok) throw new Error(`${m.reason} ${m.amount}: ${r.error}`);
    return r.session;
  }, s);
const onlyFree = (text: string) => ({ ok: false, error: `Only ₹${text} can be taken out; the float stays in the till.` });

describe("free cash (R3)", () => {
  it("AC 3: 300 of cash sales over a float of 5,000 lets exactly 300 out, by either reason, and nothing after it", () => {
    for (const reason of ["expense", "to-bank"] as const) {
      expect(addCashMove(till(), [cashSale(300)], move(reason, 301))).toEqual(onlyFree("300.00"));
      expect(addCashMove(till(), [cashSale(300)], move(reason, 300.01))).toEqual(onlyFree("300.00"));
      const empty = add(till(), [cashSale(300)], move(reason, 300));
      expect(expectedAmounts(empty, [cashSale(300)]).cash).toBe(5000);
      expect(addCashMove(empty, [cashSale(300)], move(reason, 0.01))).toEqual(onlyFree("0.00"));
    }
  });

  it("counts the change given, and leaves out card, UPI, credit, points and another session's cash", () => {
    const sales: SessionSale[] = [
      cashSale(2000, 650.5), // 1,349.50 stays
      { sessionId: "s1", tenders: [{ method: "card", amount: 900 }, { method: "upi", amount: 800 }, { method: "store-credit", amount: 70 }, { method: "points", amount: 60 }], changeGiven: 0 },
      cashSale(9999, 0, "s2"),
    ];
    expect(addCashMove(till(), sales, move("to-bank", 1349.51))).toEqual(onlyFree("1,349.50"));
    expect(addCashMove(till(), sales, move("to-bank", 1349.5)).ok).toBe(true);
  });

  it("change brought in can be taken out again, not one paisa more, with no sales at all", () => {
    const s = add(till(), [], move("change", 1000));
    expect(addCashMove(s, [], move("expense", 1000.01))).toEqual(onlyFree("1,000.00"));
    expect(expectedAmounts(add(s, [], move("expense", 1000)), []).cash).toBe(5000);
  });
});

describe("money returned", () => {
  it("comes back in full in two parts, one paisa more is refused, and it can then be spent again", () => {
    const sales = [cashSale(400)];
    const spent = add(till(), sales, move("expense", 350));
    expect(addCashMove(spent, sales, move("expense-returned", 350.01)).ok).toBe(false);
    const back = add(spent, sales, move("expense-returned", 100.1), move("expense-returned", 249.9));
    expect(expectedAmounts(back, sales).cash).toBe(5400);
    expect(addCashMove(back, sales, move("expense-returned", 0.01)).ok).toBe(false);
    expect(addCashMove(back, sales, move("expense", 400.01))).toEqual(onlyFree("400.00"));
    expect(cashMoveTotals(add(back, sales, move("expense", 400)))).toEqual({ expense: 750, "to-bank": 0, change: 0, "expense-returned": 350 });
  });

  it("cash sent to the bank is not an expense, so none of it can come back as unspent money", () => {
    const sales = [cashSale(500)];
    expect(addCashMove(add(till(), sales, move("to-bank", 500)), sales, move("expense-returned", 1)).ok).toBe(false);
  });
});

describe("amount and note", () => {
  it("0.1 + 0.2 in is exactly 0.3 out: no paisa is lost or found", () => {
    const s = add(till({ float: 0 }), [], move("change", 0.1), move("change", 0.2));
    expect(cashMoveTotals(s).change).toBe(0.3);
    expect(expectedAmounts(s, []).cash).toBe(0.3);
    expect(addCashMove(s, [], move("to-bank", 0.31))).toEqual(onlyFree("0.30"));
    expect(expectedAmounts(add(s, [], move("to-bank", 0.3)), []).cash).toBe(0);
  });

  it.each([0, -0, 0.001, 0.009, 1.005, 0.1 + 0.2, -0.01, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])("refuses the amount %s for every reason", (amount) => {
    const sales = [cashSale(1000)];
    const s = add(till(), sales, move("expense", 100)); // so that a return is possible
    for (const reason of REASONS) expect(addCashMove(s, sales, move(reason, amount)), reason).toEqual({ ok: false, error: "Enter the amount in rupees and paise, above zero" });
  });

  it("refuses a blank note for every reason and stores a real one trimmed", () => {
    const sales = [cashSale(1000)];
    const s = add(till(), sales, move("expense", 100));
    for (const reason of REASONS) for (const note of ["", "   ", "\n\t"]) expect(addCashMove(s, sales, move(reason, 1, note)), reason).toEqual({ ok: false, error: "Write a note" });
    expect(add(s, sales, move("expense", 1, "  Courier \n")).cashMoves!.at(-1)).toEqual({ at: "t1", by: "A", reason: "expense", amount: 1, note: "Courier" });
  });
});

describe("the session", () => {
  it.each(["closed", "reviewed"] as const)("a %s session takes no movement of any kind", (status) => {
    for (const reason of REASONS) expect(addCashMove(till({ status, cashMoves: [move("expense", 100)] }), [cashSale(1000)], move(reason, 1)), reason).toEqual({ ok: false, error: "Cash can move only while the till is open" });
  });

  it("earlier entries stay as they were: a new one goes last and the given session is not changed", () => {
    const first = Object.freeze(move("change", 10, "first"));
    const s = Object.freeze(till({ cashMoves: Object.freeze([first]) as CashMove[] }));
    expect(add(s, [], move("expense", 5, "second")).cashMoves).toEqual([first, move("expense", 5, "second")]);
    expect(s.cashMoves).toEqual([first]);
  });
});
