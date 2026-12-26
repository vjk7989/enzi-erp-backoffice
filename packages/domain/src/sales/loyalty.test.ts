import { setPolicySource } from "../policy";
import { describe, expect, it } from "vitest";
import { balance, earn, expiresOn, expiringWithin, forReturn, nextExpiry, redeem, usablePoints, waitingPoints, type PointEntry } from "./loyalty";

const e = (at: string, kind: PointEntry["kind"], points: number, ref = "o"): PointEntry => ({ at, customerId: "c1", kind, points, ref });

describe("earn", () => {
  it("1 point per ₹100, founding doubles, nothing under ₹100", () => {
    expect(earn("c1", 2499, "member", "o", "2026-12-11")?.points).toBe(24);
    expect(earn("c1", 2499, "founding", "o", "2026-12-11")?.points).toBe(48);
    expect(earn("c1", 99, "member", "o", "2026-12-11")).toBeNull();
  });
});

describe("expiry", () => {
  it("12 months, 29 Feb clamps", () => {
    expect(expiresOn("2026-12-11")).toBe("2027-12-11");
    expect(expiresOn("2028-02-29")).toBe("2029-02-28");
  });
  it("lapses on the anniversary", () => {
    const l = [e("2026-01-15", "earn", 50)];
    expect(balance(l, "c1", "2027-01-14")).toBe(50);
    expect(balance(l, "c1", "2027-01-15")).toBe(0);
  });
  it("FIFO across partial redemptions", () => {
    const l = [e("2026-01-10", "earn", 100), e("2026-06-10", "earn", 100), e("2026-07-01", "redeem", 130)];
    // the oldest lot is used first: 100 from January, 30 from June
    expect(balance(l, "c1", "2026-12-01")).toBe(70);
    expect(expiringWithin(l, "c1", 30, "2026-12-20")).toBe(0);
    expect(expiringWithin(l, "c1", 30, "2027-06-01")).toBe(70);
    expect(balance(l, "c1", "2027-01-10")).toBe(70);
  });
  it("expiringWithin boundaries", () => {
    const l = [e("2026-01-15", "earn", 40)];
    expect(expiringWithin(l, "c1", 30, "2026-12-16")).toBe(40); // expires 2027-01-15 = today + 30
    expect(expiringWithin(l, "c1", 29, "2026-12-16")).toBe(0);
    expect(expiringWithin(l, "c1", 30, "2027-01-15")).toBe(0); // already lapsed
  });
});

describe("redeem", () => {
  it("refuses more than the balance, and bad amounts", () => {
    const l = [e("2026-12-01", "earn", 50)];
    expect(redeem(l, "c1", 51, "o2", "2026-12-11").ok).toBe(false);
    expect(redeem(l, "c1", 0, "o2", "2026-12-11").ok).toBe(false);
    expect(redeem(l, "c1", 1.5, "o2", "2026-12-11").ok).toBe(false);
    expect(redeem(l, "c1", 50, "o2", "2026-12-11")).toMatchObject({ ok: true, entry: { kind: "redeem", points: 50 } });
  });
  it("does not count expired points", () => {
    expect(redeem([e("2025-12-01", "earn", 50)], "c1", 1, "o", "2026-12-11").ok).toBe(false);
  });
});

describe("forReturn", () => {
  const base = [e("2026-12-01", "earn", 25), e("2026-12-01", "redeem", 10)];
  const o = { customerId: "c1", orderRef: "o", orderValue: 3000, at: "2026-12-11" };
  it("reverses and restores pro rata, rounded", () => {
    const r = forReturn(base, { ...o, returnedValue: 1000 }); // 1/3: 8.33 -> 8, 3.33 -> 3
    expect(r.map((x) => [x.kind, x.points])).toEqual([["reverse", 8], ["restore", 3]]);
  });
  it("never goes past what is open on the order", () => {
    const first = forReturn(base, { ...o, returnedValue: 2500 });
    const all = [...base, ...first];
    const second = forReturn(all, { ...o, returnedValue: 2500, previouslyReturnedValue: 2500 });
    expect(first.map((x) => x.points)).toEqual([21, 8]);
    expect(second.map((x) => x.points)).toEqual([4, 2]);
  });
  it("makes no zero entries", () => {
    expect(forReturn(base, { ...o, returnedValue: 10 })).toEqual([]);
  });
});

describe("forReturn cumulative", () => {
  it("three partial returns reverse and restore exactly everything", () => {
    const base = [e("2026-12-01", "earn", 25), e("2026-12-01", "redeem", 10)];
    let l = base;
    let prev = 0;
    for (const v of [1000, 1000, 1000]) {
      l = [...l, ...forReturn(l, { customerId: "c1", orderRef: "o", orderValue: 3000, returnedValue: v, previouslyReturnedValue: prev, at: "2026-12-11" })];
      prev += v;
    }
    const sum = (k: PointEntry["kind"]) => l.filter((x) => x.kind === k).reduce((s, x) => s + x.points, 0);
    expect(sum("reverse")).toBe(25);
    expect(sum("restore")).toBe(10);
  });
});

describe("other customers", () => {
  const mixed = [e("2026-12-01", "earn", 50), { ...e("2026-12-01", "earn", 500), customerId: "c2" }];
  it("balance, expiring and redeem only count the given customer", () => {
    expect(balance(mixed, "c1", "2026-12-11")).toBe(50);
    expect(expiringWithin(mixed, "c1", 365, "2026-12-11")).toBe(50);
    expect(redeem(mixed, "c1", 51, "o", "2026-12-11").ok).toBe(false);
  });
});

describe("nextExpiry", () => {
  it("is the earliest live lot, after FIFO use", () => {
    const list = [e("2025-12-15", "earn", 10), e("2026-03-01", "earn", 20), e("2026-04-01", "redeem", 10)];
    expect(nextExpiry(list, "c1", "2026-12-11")).toBe("2027-03-01");
    expect(nextExpiry(list.slice(0, 1), "c1", "2026-12-11")).toBe("2026-12-15");
  });
  it("is null with no live points, and ignores other customers", () => {
    expect(nextExpiry([e("2025-01-01", "earn", 10)], "c1", "2026-12-11")).toBeNull();
    expect(nextExpiry([e("2026-03-01", "earn", 10)], "c2", "2026-12-11")).toBeNull();
  });
});

it("a new founding multiplier changes only later sales", () => {
  const before = earn("c1", 2500, "founding", "o1", "2026-12-11")!;
  expect(before.points).toBe(50);
  setPolicySource(() => ({ "selling.foundingPointsTimes": 3 }));
  expect(earn("c1", 2500, "founding", "o2", "2026-12-12")?.points).toBe(75);
  expect(balance([before], "c1", "2026-12-12")).toBe(50);
  setPolicySource(() => ({}));
});

describe("waiting points (E35.5)", () => {
  // window 15 days: 300 old points, 126 earned on 1 Dec; returns are accepted up to 16 Dec
  const l = [e("2026-06-01", "earn", 300, "old"), e("2026-12-01", "earn", 126, "new")];
  const own = (x: PointEntry) => x.at;

  it("can use the new points from the 17th, not the 16th", () => {
    expect(waitingPoints(l, "c1", "2026-12-16", own)).toEqual([{ ref: "new", points: 126, from: "2026-12-17" }]);
    expect(usablePoints(l, "c1", "2026-12-16", own)).toBe(300);
    expect(usablePoints(l, "c1", "2026-12-17", own)).toBe(426);
    expect(redeem(l, "c1", 301, "r", "2026-12-16", own)).toEqual({ ok: false, error: "Only 300 points can be used now; 126 more after the return window." });
    expect(redeem(l, "c1", 300, "r", "2026-12-16", own).ok).toBe(true);
    expect(redeem(l, "c1", 426, "r", "2026-12-17", own).ok).toBe(true);
    expect(balance(l, "c1", "2026-12-10")).toBe(426);
  });
  it("counts reversed points once", () => {
    const back = [...l, e("2026-12-05", "reverse", 63, "new")];
    expect(balance(back, "c1", "2026-12-10")).toBe(363);
    expect(usablePoints(back, "c1", "2026-12-10", own)).toBe(300);
  });
  it("waits without a date until the start is known, and never goes below zero", () => {
    const spent = [e("2026-12-01", "earn", 100, "web"), e("2026-12-02", "redeem", 60)];
    expect(waitingPoints(spent, "c1", "2027-01-30", () => null)).toEqual([{ ref: "web", points: 100, from: null }]);
    expect(usablePoints(spent, "c1", "2027-01-30", () => null)).toBe(0);
  });
  it("waits through the last live day of a 365-day window, then has lapsed", () => {
    setPolicySource(() => ({ "selling.returnWindowDays": 365 }));
    const year = [e("2025-12-01", "earn", 100, "new"), e("2026-06-01", "earn", 200, "old")];
    const start = (x: PointEntry) => (x.ref === "new" ? x.at : "2024-01-01");
    expect(usablePoints(year, "c1", "2026-11-30", start)).toBe(200);
    expect(waitingPoints(year, "c1", "2026-11-30", start)).toHaveLength(1);
    expect(usablePoints(year, "c1", "2026-12-01", start)).toBe(200);
    expect(waitingPoints(year, "c1", "2026-12-01", start)).toEqual([]);
    setPolicySource(() => ({}));
  });
  it("follows the return window at once; 0 days means the next day", () => {
    setPolicySource(() => ({ "selling.returnWindowDays": 0 }));
    expect(usablePoints(l, "c1", "2026-12-01", own)).toBe(300);
    expect(usablePoints(l, "c1", "2026-12-02", own)).toBe(426);
    setPolicySource(() => ({}));
  });
});
