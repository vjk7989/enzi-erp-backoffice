import { describe, expect, it } from "vitest";
import { balance, expiringWithin, nextExpiry, type PointEntry } from "./loyalty";

const e = (at: string, kind: PointEntry["kind"], points: number, customerId = "c1"): PointEntry => ({ at, customerId, kind, points, ref: "o" });
const TODAY = "2026-12-11";

describe("nextExpiry: partly redeemed lots (FIFO)", () => {
  const earns = [e("2026-01-01", "earn", 10), e("2026-02-01", "earn", 20)];
  it("a partly used oldest lot still sets the date", () => {
    expect(nextExpiry([...earns, e("2026-03-01", "redeem", 5)], "c1", TODAY)).toBe("2027-01-01");
    expect(nextExpiry([...earns, e("2026-03-01", "redeem", 9)], "c1", TODAY)).toBe("2027-01-01");
  });
  it("a fully used oldest lot moves the date to the next lot", () => {
    expect(nextExpiry([...earns, e("2026-03-01", "redeem", 10)], "c1", TODAY)).toBe("2027-02-01");
    expect(nextExpiry([...earns, e("2026-03-01", "redeem", 15)], "c1", TODAY)).toBe("2027-02-01");
  });
  it("everything redeemed or reversed is null", () => {
    expect(nextExpiry([...earns, e("2026-03-01", "redeem", 30)], "c1", TODAY)).toBeNull();
    expect(nextExpiry([...earns, e("2026-03-01", "reverse", 30)], "c1", TODAY)).toBeNull();
  });
  it("a restore makes a new lot with its own date", () => {
    const l = [...earns, e("2026-03-01", "redeem", 30), e("2026-06-01", "restore", 4)];
    expect(nextExpiry(l, "c1", TODAY)).toBe("2027-06-01");
  });
});

describe("nextExpiry: today and tomorrow", () => {
  it("a lot expiring today is no longer live", () => {
    expect(nextExpiry([e("2025-12-11", "earn", 10)], "c1", TODAY)).toBeNull();
    expect(nextExpiry([e("2025-12-11", "earn", 10), e("2026-04-01", "earn", 5)], "c1", TODAY)).toBe("2027-04-01");
  });
  it("a lot expiring tomorrow is the next expiry", () => {
    expect(nextExpiry([e("2025-12-12", "earn", 10), e("2026-04-01", "earn", 5)], "c1", TODAY)).toBe("2026-12-12");
  });
});

describe("nextExpiry: no live lots", () => {
  it("is null for no entries, for another customer only, and for only debits", () => {
    expect(nextExpiry([], "c1", TODAY)).toBeNull();
    expect(nextExpiry([e("2026-05-01", "earn", 10, "c2")], "c1", TODAY)).toBeNull();
    expect(nextExpiry([e("2026-05-01", "redeem", 10), e("2026-05-02", "reverse", 3)], "c1", TODAY)).toBeNull();
  });
  it("is non-null exactly when the balance is above zero", () => {
    const cases: PointEntry[][] = [
      [],
      [e("2025-01-01", "earn", 10)],
      [e("2026-01-01", "earn", 10), e("2026-02-01", "redeem", 10)],
      [e("2026-01-01", "earn", 10), e("2026-02-01", "redeem", 3)],
      [e("2025-12-11", "earn", 10)],
      [e("2025-12-12", "earn", 10)],
    ];
    for (const l of cases) expect(nextExpiry(l, "c1", TODAY) !== null).toBe(balance(l, "c1", TODAY) > 0);
  });
});

describe("nextExpiry: across a year end", () => {
  it("31 Dec earn lapses on 31 Dec next year, then the 1 Jan lot is next", () => {
    const l = [e("2025-12-31", "earn", 10), e("2026-01-01", "earn", 20)];
    expect(nextExpiry(l, "c1", "2026-12-30")).toBe("2026-12-31");
    expect(nextExpiry(l, "c1", "2026-12-31")).toBe("2027-01-01");
    expect(nextExpiry(l, "c1", "2027-01-01")).toBeNull();
  });
  it("the date is inside the 30-day window exactly when expiringWithin counts points", () => {
    const l = [e("2026-01-10", "earn", 7)]; // expires 2027-01-10 = today + 30
    expect(nextExpiry(l, "c1", TODAY)).toBe("2027-01-10");
    expect(expiringWithin(l, "c1", 30, TODAY)).toBe(7);
    const m = [e("2026-01-11", "earn", 7)]; // expires 2027-01-11 = today + 31
    expect(nextExpiry(m, "c1", TODAY)).toBe("2027-01-11");
    expect(expiringWithin(m, "c1", 30, TODAY)).toBe(0);
  });
  it("29 Feb earn lapses on 28 Feb", () => {
    expect(nextExpiry([e("2024-02-29", "earn", 1)], "c1", "2025-01-01")).toBe("2025-02-28");
  });
});

describe("nextExpiry: input handling", () => {
  it("picks the earliest date even when entries are not in date order", () => {
    expect(nextExpiry([e("2026-05-01", "earn", 10), e("2026-02-01", "earn", 10)], "c1", TODAY)).toBe("2027-02-01");
  });
  it("does not change the entries", () => {
    const l = Object.freeze([Object.freeze(e("2026-01-01", "earn", 10)), Object.freeze(e("2026-02-01", "redeem", 4))]);
    expect(() => nextExpiry(l, "c1", TODAY)).not.toThrow();
    expect(l[0].points).toBe(10);
  });
});
