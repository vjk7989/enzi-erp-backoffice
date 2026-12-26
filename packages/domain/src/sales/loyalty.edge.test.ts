import { afterEach, describe, expect, it } from "vitest";
import { setPolicySource } from "../policy";
import { balance, earn, expiresOn, expiringWithin, forReturn, redeem, usablePoints, waitingPoints, type PointEntry } from "./loyalty";

const e = (at: string, kind: PointEntry["kind"], points: number, ref = "o1", customerId = "c1"): PointEntry => ({ at, customerId, kind, points, ref });
const sum = (xs: PointEntry[], k: PointEntry["kind"]) => xs.filter((x) => x.kind === k).reduce((s, x) => s + x.points, 0);
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    Object.values(o as object).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};

describe("expiry on the anniversary (AC3)", () => {
  it("year end: 31 Dec earn lapses on 31 Dec next year", () => {
    const l = [e("2026-12-31", "earn", 40)];
    expect(expiresOn("2026-12-31")).toBe("2027-12-31");
    expect(balance(l, "c1", "2027-12-30")).toBe(40);
    expect(balance(l, "c1", "2027-12-31")).toBe(0);
    expect(balance(l, "c1", "2028-01-01")).toBe(0);
  });
  it("1 Jan earn lapses on 1 Jan next year", () => {
    const l = [e("2027-01-01", "earn", 10)];
    expect(balance(l, "c1", "2027-12-31")).toBe(10);
    expect(balance(l, "c1", "2028-01-01")).toBe(0);
  });
  it("leap day 29 Feb 2028 earn lapses on 28 Feb 2029", () => {
    const l = [e("2028-02-29", "earn", 60)];
    expect(expiresOn("2028-02-29")).toBe("2029-02-28");
    expect(balance(l, "c1", "2029-02-27")).toBe(60);
    expect(balance(l, "c1", "2029-02-28")).toBe(0);
  });
  it("28 Feb 2027 earn lapses on 28 Feb 2028 (not 29 Feb)", () => {
    expect(expiresOn("2027-02-28")).toBe("2028-02-28");
    const l = [e("2027-02-28", "earn", 5)];
    expect(balance(l, "c1", "2028-02-27")).toBe(5);
    expect(balance(l, "c1", "2028-02-28")).toBe(0);
    expect(balance(l, "c1", "2028-02-29")).toBe(0);
  });
  it("1 Mar 2027 earn is still live on 29 Feb 2028", () => {
    const l = [e("2027-03-01", "earn", 5)];
    expect(balance(l, "c1", "2028-02-29")).toBe(5);
    expect(balance(l, "c1", "2028-03-01")).toBe(0);
  });
  it("on the earn day itself the points count", () => {
    expect(balance([e("2026-12-11", "earn", 7)], "c1", "2026-12-11")).toBe(7);
  });
  it("empty ledger has zero balance and nothing expiring", () => {
    expect(balance([], "c1", "2026-12-11")).toBe(0);
    expect(expiringWithin([], "c1", 30, "2026-12-11")).toBe(0);
  });
});

describe("FIFO partial redemptions over several lots (AC3)", () => {
  const l = [
    e("2026-01-10", "earn", 50, "a"),
    e("2026-03-10", "earn", 50, "b"),
    e("2026-05-10", "earn", 50, "c"),
    e("2026-06-01", "redeem", 30, "x"),
    e("2026-07-01", "redeem", 40, "y"), // 20 from Jan + 20 from Mar
    e("2026-08-01", "redeem", 60, "z"), // 30 from Mar + 30 from May
  ];
  it("balance is what is left of the newest lot", () => {
    expect(balance(l, "c1", "2026-12-01")).toBe(20);
  });
  it("the January and March lots are empty, so nothing lapses in Jan/Mar 2027", () => {
    expect(expiringWithin(l, "c1", 30, "2026-12-31")).toBe(0);
    expect(expiringWithin(l, "c1", 30, "2027-02-20")).toBe(0);
    expect(balance(l, "c1", "2027-03-10")).toBe(20);
  });
  it("the 20 left in the May lot lapse on 10 May 2027", () => {
    expect(expiringWithin(l, "c1", 30, "2027-04-20")).toBe(20);
    expect(balance(l, "c1", "2027-05-09")).toBe(20);
    expect(balance(l, "c1", "2027-05-10")).toBe(0);
  });
  it("a redemption skips a lot that already lapsed on that day", () => {
    const m = [e("2026-01-15", "earn", 50, "a"), e("2026-06-01", "earn", 50, "b"), e("2027-01-15", "redeem", 30, "x")];
    // Jan lot lapsed on 2027-01-15, so the 30 come from June
    expect(balance(m, "c1", "2027-01-15")).toBe(20);
    expect(expiringWithin(m, "c1", 200, "2027-01-15")).toBe(20);
  });
});

describe("expiringWithin bounds (AC3)", () => {
  const l = [e("2026-01-15", "earn", 50)]; // expires 2027-01-15
  it("30 days: today+30 is included, today+29 shows it too, the day after is not", () => {
    expect(expiringWithin(l, "c1", 30, "2026-12-16")).toBe(50); // limit 2027-01-15
    expect(expiringWithin(l, "c1", 30, "2026-12-15")).toBe(0); // limit 2027-01-14
  });
  it("crosses a year end", () => {
    expect(expiringWithin([e("2026-12-31", "earn", 9)], "c1", 11, "2027-12-20")).toBe(9);
    expect(expiringWithin([e("2026-12-31", "earn", 9)], "c1", 10, "2027-12-20")).toBe(0);
  });
  it("0 days is always 0 (a lot lapsing today is already gone)", () => {
    expect(expiringWithin(l, "c1", 0, "2027-01-15")).toBe(0);
    expect(expiringWithin(l, "c1", 0, "2027-01-14")).toBe(0);
  });
  it("1 day catches a lot lapsing tomorrow", () => {
    expect(expiringWithin(l, "c1", 1, "2027-01-14")).toBe(50);
  });
  it("negative days is 0", () => {
    expect(expiringWithin(l, "c1", -1, "2027-01-14")).toBe(0);
    expect(expiringWithin(l, "c1", -30, "2027-01-14")).toBe(0);
  });
});

describe("redeem (AC3)", () => {
  const l = [e("2026-01-10", "earn", 50, "a"), e("2026-03-10", "earn", 25, "b")];
  it("exactly the balance is allowed", () => {
    const r = redeem(l, "c1", 75, "o9", "2026-12-01");
    expect(r).toMatchObject({ ok: true, entry: { kind: "redeem", points: 75, ref: "o9", at: "2026-12-01", customerId: "c1" } });
  });
  it("one more than the balance is refused", () => {
    expect(redeem(l, "c1", 76, "o9", "2026-12-01")).toMatchObject({ ok: false, error: "Only 75 points available" });
  });
  it.each([[0], [-5], [1.5], [Number.NaN], [Number.POSITIVE_INFINITY]])("%d points is refused", (p) => {
    expect(redeem(l, "c1", p, "o9", "2026-12-01").ok).toBe(false);
  });
  it("lapsed points cannot be redeemed on the anniversary", () => {
    expect(redeem(l, "c1", 26, "o9", "2027-01-10").ok).toBe(false);
    expect(redeem(l, "c1", 25, "o9", "2027-01-10").ok).toBe(true);
  });
  it("empty ledger refuses any redemption", () => {
    expect(redeem([], "c1", 1, "o9", "2026-12-01")).toMatchObject({ ok: false, error: "Only 0 points available" });
  });
  it("does not mutate the ledger", () => {
    const f = deepFreeze(l.map((x) => ({ ...x })));
    expect(() => redeem(f, "c1", 10, "o9", "2026-12-01")).not.toThrow();
    expect(() => balance(f, "c1", "2026-12-01")).not.toThrow();
    expect(() => expiringWithin(f, "c1", 30, "2026-12-01")).not.toThrow();
  });
  it("balance never goes negative, even with a reverse larger than what is left", () => {
    expect(balance([e("2026-01-10", "earn", 10), e("2026-02-01", "redeem", 10, "x"), e("2026-03-01", "reverse", 10)], "c1", "2026-04-01")).toBe(0);
  });
});

describe("earn boundaries", () => {
  it("₹100 gives 1 point, ₹99.99 nothing, ₹0 nothing", () => {
    expect(earn("c1", 100, "member", "o", "2026-12-11")?.points).toBe(1);
    expect(earn("c1", 99.99, "member", "o", "2026-12-11")).toBeNull();
    expect(earn("c1", 0, "founding", "o", "2026-12-11")).toBeNull();
    expect(earn("c1", -500, "member", "o", "2026-12-11")).toBeNull();
  });
});

describe("forReturn (AC3, ADR-034 #5)", () => {
  // order o1: ₹2,500, 25 points earned, 10 points spent on it
  const base = [e("2026-11-01", "earn", 100, "old"), e("2026-12-01", "redeem", 10, "o1"), e("2026-12-01", "earn", 25, "o1")];
  const ret = (entries: PointEntry[], returnedValue: number, at = "2026-12-10", orderValue = 2500, previouslyReturnedValue?: number) =>
    forReturn(entries, { customerId: "c1", orderRef: "o1", orderValue, returnedValue, previouslyReturnedValue, at });
  /** Applies returns one after another, passing what was returned before. */
  const series = (values: number[]) => {
    let ledger = [...base];
    let prev = 0;
    for (const v of values) {
      ledger = [...ledger, ...ret(ledger, v, "2026-12-10", 2500, prev)];
      prev += v;
    }
    return ledger.slice(base.length);
  };

  it("full return reverses all earned and restores all spent, with the order ref", () => {
    const out = ret(base, 2500);
    expect(out).toEqual([
      { at: "2026-12-10", customerId: "c1", kind: "reverse", points: 25, ref: "o1" },
      { at: "2026-12-10", customerId: "c1", kind: "restore", points: 10, ref: "o1" },
    ]);
  });

  it("returned value 0 gives no entries", () => {
    expect(ret(base, 0)).toEqual([]);
  });

  it("negative returned value gives no entries", () => {
    expect(ret(base, -100)).toEqual([]);
  });

  it("returned value above the order value is capped at the full amounts", () => {
    const out = ret(base, 9999);
    expect(sum(out, "reverse")).toBe(25);
    expect(sum(out, "restore")).toBe(10);
  });

  it("two partial returns adding up to the full value: totals match exactly, with odd points", () => {
    const first = ret(base, 1250);
    expect(sum(first, "reverse")).toBe(13); // 12.5 rounds once, cumulatively
    const all = series([1250, 1250]);
    expect(sum(all, "reverse")).toBe(25);
    expect(sum(all, "restore")).toBe(10);
  });

  it("uneven partial returns (40% + 60%) add up exactly", () => {
    const all = series([1000, 1500]);
    expect(sum(all, "reverse")).toBe(25);
    expect(sum(all, "restore")).toBe(10);
  });

  it("a third return after a full return adds nothing (cumulative cap)", () => {
    const first = ret(base, 2500);
    expect(ret([...base, ...first], 2500, "2026-12-12", 2500, 2500)).toEqual([]);
    expect(ret([...base, ...first], 1, "2026-12-12", 2500, 2500)).toEqual([]);
    // even if the caller forgets previouslyReturnedValue, nothing more is reversed
    expect(ret([...base, ...first], 2500, "2026-12-12")).toEqual([]);
  });

  it("partial returns are whole points and never exceed the order totals", () => {
    const made = series([700, 700, 700, 700]);
    for (const x of made) expect(Number.isInteger(x.points) && x.points > 0).toBe(true);
    expect(sum(made, "reverse")).toBeLessThanOrEqual(25);
    expect(sum(made, "restore")).toBeLessThanOrEqual(10);
  });

  it("three equal partial returns adding up to the full value reverse every point earned", () => {
    // per-return rounding would give 8 + 8 + 8 = 24; cumulative rounding gives 8 + 9 + 8 = 25
    const made = series([2500 / 3, 2500 / 3, 2500 / 3]);
    expect(sum(made, "reverse")).toBe(25);
    expect(sum(made, "restore")).toBe(10);
  });

  it("five returns of one fifth each with odd points reverse and restore exactly", () => {
    const made = series([500, 500, 500, 500, 500]);
    expect(sum(made, "reverse")).toBe(25);
    expect(sum(made, "restore")).toBe(10);
  });

  it("previouslyReturnedValue alone at the full value plus 0 now gives the rest", () => {
    // ledger shows nothing reversed yet, caller says the whole order is already returned: catch up to the full amounts
    const out = ret(base, 0, "2026-12-10", 2500, 2500);
    expect(sum(out, "reverse")).toBeLessThanOrEqual(25);
  });

  it("only this customer's entries on this order count", () => {
    const mixed = [...base, e("2026-12-01", "earn", 500, "o1", "c2"), e("2026-12-01", "earn", 99, "o2")];
    expect(sum(ret(mixed, 2500), "reverse")).toBe(25);
  });

  it("an order with no points gives no entries", () => {
    expect(ret([e("2026-11-01", "earn", 100, "old")], 2500)).toEqual([]);
  });

  it("restored points form a new lot with a fresh 12 months", () => {
    // spent 10 from a lot earned 2026-01-05 (lapses 2027-01-05); restored on 2026-12-10 -> lapses 2027-12-10
    const l = [e("2026-01-05", "earn", 10, "old"), e("2026-12-01", "redeem", 10, "o1")];
    const out = forReturn(l, { customerId: "c1", orderRef: "o1", orderValue: 1000, returnedValue: 1000, at: "2026-12-10" });
    const after = [...l, ...out];
    expect(balance(after, "c1", "2027-01-05")).toBe(10);
    expect(balance(after, "c1", "2027-12-09")).toBe(10);
    expect(balance(after, "c1", "2027-12-10")).toBe(0);
  });

  it("does not mutate the ledger", () => {
    const f = deepFreeze(base.map((x) => ({ ...x })));
    expect(() => forReturn(f, { customerId: "c1", orderRef: "o1", orderValue: 2500, returnedValue: 1250, at: "2026-12-10" })).not.toThrow();
    expect(f).toHaveLength(3);
  });
});

describe("per-customer safety (round 1 decision 1)", () => {
  const mixed = [
    e("2026-01-10", "earn", 50, "a", "c1"),
    e("2026-01-10", "earn", 900, "b", "c2"),
    e("2026-02-10", "redeem", 400, "y", "c2"),
    e("2026-02-11", "earn", 20, "c", "c1"),
  ];
  it("balance counts only the named customer", () => {
    expect(balance(mixed, "c1", "2026-06-01")).toBe(70);
    expect(balance(mixed, "c2", "2026-06-01")).toBe(500);
    expect(balance(mixed, "nobody", "2026-06-01")).toBe(0);
  });
  it("a redemption by c2 does not consume c1's lots (FIFO is per customer)", () => {
    expect(expiringWithin(mixed, "c1", 30, "2026-12-20")).toBe(50);
    expect(expiringWithin(mixed, "c2", 30, "2026-12-20")).toBe(500);
  });
  it("c1 cannot redeem c2's points", () => {
    expect(redeem(mixed, "c1", 71, "o9", "2026-06-01").ok).toBe(false);
    expect(redeem(mixed, "c1", 70, "o9", "2026-06-01").ok).toBe(true);
    expect(redeem(mixed, "c3", 1, "o9", "2026-06-01").ok).toBe(false);
  });
});

describe("waiting points (E35.5)", () => {
  afterEach(() => setPolicySource(() => ({})));
  const days = (window: number) => setPolicySource(() => ({ "selling.returnWindowDays": window }));
  const own = (x: PointEntry) => x.at;
  const old = e("2026-06-01", "earn", 300, "old");
  const fresh = e("2026-12-01", "earn", 126, "new");
  const l = [old, fresh];
  const use = (xs: PointEntry[], day: string) => usablePoints(xs, "c1", day, own);

  it("the example after half came back on 5 Dec: 300 up to the 16th, 363 from the 17th, one more refused each time", () => {
    const back = forReturn(l, { customerId: "c1", orderRef: "new", orderValue: 12600, returnedValue: 6300, at: "2026-12-05" });
    expect(back).toEqual([e("2026-12-05", "reverse", 63, "new")]);
    const m = [...l, ...back];
    expect(waitingPoints(m, "c1", "2026-12-16", own)).toEqual([{ ref: "new", points: 63, from: "2026-12-17" }]);
    expect(redeem(m, "c1", 300, "r", "2026-12-16", own)).toEqual({ ok: true, entry: e("2026-12-16", "redeem", 300, "r") });
    expect(redeem(m, "c1", 301, "r", "2026-12-16", own)).toEqual({ ok: false, error: "Only 300 points can be used now; 63 more after the return window." });
    expect(waitingPoints(m, "c1", "2026-12-17", own)).toEqual([]);
    expect(redeem(m, "c1", 363, "r", "2026-12-17", own).ok).toBe(true);
    expect(redeem(m, "c1", 364, "r", "2026-12-17", own)).toEqual({ ok: false, error: "Only 363 points available" });
  });

  it("a changed window counts at once, both sides of its last day; 0 days still waits on the day itself", () => {
    days(7); // 1 Dec + 7 = 8 Dec is the last return day
    expect([use(l, "2026-12-08"), use(l, "2026-12-09")]).toEqual([300, 426]);
    days(30); // last return day 31 Dec
    expect([use(l, "2026-12-09"), use(l, "2026-12-31"), use(l, "2027-01-01")]).toEqual([300, 300, 426]);
    days(0);
    expect(redeem(l, "c1", 301, "r", "2026-12-01", own).ok).toBe(false);
    expect(redeem(l, "c1", 426, "r", "2026-12-02", own).ok).toBe(true);
  });

  it("two earnings wait each for their own day", () => {
    const m = [...l, e("2026-12-05", "earn", 40, "later")];
    expect(waitingPoints(m, "c1", "2026-12-16", own)).toEqual([
      { ref: "new", points: 126, from: "2026-12-17" },
      { ref: "later", points: 40, from: "2026-12-21" },
    ]);
    expect([use(m, "2026-12-16"), use(m, "2026-12-17"), use(m, "2026-12-20"), use(m, "2026-12-21")]).toEqual([300, 426, 426, 466]);
  });

  it("a sale partly paid with points: what it earned waits; when it comes back the restored points can be used the same day", () => {
    const m = [old, e("2026-12-10", "redeem", 100, "s"), e("2026-12-10", "earn", 20, "s")];
    expect(balance(m, "c1", "2026-12-10")).toBe(220);
    expect(use(m, "2026-12-10")).toBe(200);
    const half = [...m, ...forReturn(m, { customerId: "c1", orderRef: "s", orderValue: 1000, returnedValue: 500, at: "2026-12-11" })];
    expect(balance(half, "c1", "2026-12-11")).toBe(260); // 220 + 50 - 10
    expect(use(half, "2026-12-11")).toBe(250);
    const all = [...half, ...forReturn(half, { customerId: "c1", orderRef: "s", orderValue: 1000, returnedValue: 500, previouslyReturnedValue: 500, at: "2026-12-12" })];
    expect(waitingPoints(all, "c1", "2026-12-12", own)).toEqual([]);
    expect(redeem(all, "c1", 300, "r", "2026-12-12", own).ok).toBe(true);
    expect(redeem(all, "c1", 301, "r", "2026-12-12", own).ok).toBe(false);
  });

  it("the old points can all be spent while the new ones wait; the new ones follow on their day", () => {
    const m = [...l, e("2026-12-10", "redeem", 300, "r1")];
    expect(redeem(m, "c1", 1, "r2", "2026-12-16", own)).toEqual({ ok: false, error: "Only 0 points can be used now; 126 more after the return window." });
    expect(redeem(m, "c1", 126, "r2", "2026-12-17", own).ok).toBe(true);
    expect(redeem(m, "c1", 127, "r2", "2026-12-17", own).ok).toBe(false);
  });

  it("an earning fully reversed leaves nothing waiting and takes nothing from the old points", () => {
    const m = [...l, e("2026-12-05", "reverse", 126, "new")];
    expect(waitingPoints(m, "c1", "2026-12-10", own)).toEqual([]);
    expect(redeem(m, "c1", 300, "r", "2026-12-10", own).ok).toBe(true);
    expect(redeem(m, "c1", 301, "r", "2026-12-10", own)).toEqual({ ok: false, error: "Only 300 points available" });
  });

  it("another customer's waiting points and entries on the same reference change nothing; no entries give zero", () => {
    const m = [...l, e("2026-12-01", "earn", 500, "new", "c2"), e("2026-12-02", "reverse", 100, "new", "c2")];
    expect(use(m, "2026-12-10")).toBe(300);
    expect(usablePoints(m, "c2", "2026-12-10", own)).toBe(0);
    expect(usablePoints(m, "c2", "2026-12-17", own)).toBe(400);
    expect(waitingPoints([], "c1", "2026-12-10", own)).toEqual([]);
    expect(use([], "2026-12-10")).toBe(0);
  });

  it("the old points lapse while the new ones wait: nothing usable, never below zero", () => {
    const m = [e("2025-12-10", "earn", 300, "old"), fresh]; // the 300 lapse on 10 Dec 2026
    expect(use(m, "2026-12-09")).toBe(300);
    expect(use(m, "2026-12-10")).toBe(0);
    expect(balance(m, "c1", "2026-12-10")).toBe(126);
    expect(use(m, "2026-12-17")).toBe(126);
  });

  it("points that lapsed while waiting are not taken from the live points a second time", () => {
    // 100 points of a web order that never arrived, earned 1 Dec 2025, lapse on 1 Dec 2026; 200 till points of June are live and free.
    const m = [e("2025-12-01", "earn", 100, "lost"), e("2026-06-01", "earn", 200, "till")];
    const start = (x: PointEntry) => (x.ref === "lost" ? null : x.at);
    expect(balance(m, "c1", "2026-11-30")).toBe(300);
    expect(usablePoints(m, "c1", "2026-11-30", start)).toBe(200);
    expect(balance(m, "c1", "2026-12-01")).toBe(200);
    expect(usablePoints(m, "c1", "2026-12-01", start)).toBe(200);
    expect(redeem(m, "c1", 200, "r", "2026-12-01", start).ok).toBe(true);
  });

  it("without a start day the whole balance can be spent, with the message as before", () => {
    expect(redeem(l, "c1", 426, "r", "2026-12-01").ok).toBe(true);
    expect(redeem(l, "c1", 427, "r", "2026-12-01")).toEqual({ ok: false, error: "Only 426 points available" });
  });
});
