// S6.22 edges: store credit and points against 2400/2410 (exact paise, -0, no data), expired lots, oldest-first redemption,
// and the 1-30 / 31-60 / 61-90 / later expiry buckets at their exact day boundaries.
import { setPolicySource } from "../policy";
import { usablePoints, type PointEntry } from "../sales/loyalty";
import type { CreditEntry } from "../sales/store-credit";
import type { TrialRow } from "./journal";
import { pointExpiryBuckets, pointsCheck, storeCreditCheck } from "./liabilities";

const row = (code: string, closing: number): TrialRow => ({ code, name: code, opening: 0, debit: 0, credit: 0, closing });
const cr = (at: string, customerId: string, kind: CreditEntry["kind"], amount: number): CreditEntry => ({ at, customerId, kind, amount, ref: `${customerId}-${at}` });
const pt = (at: string, customerId: string, kind: PointEntry["kind"], points: number): PointEntry => ({ at, customerId, kind, points, ref: `${customerId}-${at}` });

describe("storeCreditCheck (AC 1)", () => {
  it("uses only account 2400; other accounts (2410, 1100) are ignored", () => {
    const c = storeCreditCheck([row("2410", 999), row("1100", 5), row("2400", 300)], [cr("2026-01-01", "a", "issue", 3)]);
    expect(c).toEqual({ gl: 300, subledger: 300, difference: 0 });
  });

  it("sums paise exactly over many decimal entries (no float drift)", () => {
    const entries = Array.from({ length: 10 }, (_, i) => cr(`2026-01-${String(i + 1).padStart(2, "0")}`, "a", "issue", 0.1));
    entries.push(cr("2026-02-01", "b", "issue", 0.1), cr("2026-02-02", "b", "issue", 0.2));
    // a: 10 x 0.10 = 1.00; b: 0.10 + 0.20 = 0.30
    expect(storeCreditCheck([row("2400", 130)], entries)).toEqual({ gl: 130, subledger: 130, difference: 0 });
  });

  it("is exact for large balances (crores of rupees)", () => {
    const c = storeCreditCheck([row("2400", 1_234_567_890_123)], [cr("2026-01-01", "a", "issue", 12_345_678_901.23)]);
    expect(c).toEqual({ gl: 1_234_567_890_123, subledger: 1_234_567_890_123, difference: 0 });
  });

  it("spends and reversals reduce the customer total; a fully used customer adds nothing", () => {
    const entries = [cr("2026-01-01", "a", "issue", 100), cr("2026-01-02", "a", "spend", 100), cr("2026-01-03", "b", "issue", 50), cr("2026-01-04", "b", "reverse", 20)];
    expect(storeCreditCheck([row("2400", 3000)], entries)).toEqual({ gl: 3000, subledger: 3000, difference: 0 });
  });

  it("difference is ledger less customers, either sign", () => {
    expect(storeCreditCheck([row("2400", 100)], [cr("2026-01-01", "a", "issue", 5)]).difference).toBe(-400);
    expect(storeCreditCheck([row("2400", 900)], [cr("2026-01-01", "a", "issue", 5)]).difference).toBe(400);
  });

  it("never gives -0 when everything agrees at zero", () => {
    expect(Object.is(storeCreditCheck([row("2400", -0)], []).difference, 0)).toBe(true);
    expect(Object.is(storeCreditCheck([], []).gl, 0)).toBe(true);
    expect(Object.is(storeCreditCheck([row("2400", -0)], [cr("2026-01-01", "a", "issue", 1), cr("2026-01-02", "a", "spend", 1)]).difference, 0)).toBe(true);
  });

  it("the pre-go-live share plus the unexplained remainder add up to the difference", () => {
    const goLive = "2026-11-01";
    const entries = [cr("2026-10-31", "a", "issue", 40), cr("2026-11-01", "a", "spend", 10), cr("2026-11-02", "b", "issue", 25.5)];
    // The ledger only knows what was posted from go-live: -10 + 25.50 = 15.50
    const c = storeCreditCheck([row("2400", 1550)], entries);
    const before = storeCreditCheck([], entries.filter((e) => e.at < goLive)).subledger;
    expect(before).toBe(4000);
    expect(c.difference).toBe(-before);
    expect(c.difference + before).toBe(0);
  });
});

describe("pointsCheck (AC 1)", () => {
  it("uses only 2410 and the live points times the point value", () => {
    const c = pointsCheck([row("2400", 1), row("2410", 3000)], [pt("2026-06-01", "a", "earn", 20), pt("2026-07-01", "b", "earn", 10)], "2026-12-15");
    expect(c).toEqual({ gl: 3000, subledger: 3000, difference: 0 });
  });

  it("expired lots are not a liability; a lot expiring today is gone, tomorrow it is still live", () => {
    const e = [pt("2025-12-15", "a", "earn", 7), pt("2025-12-16", "a", "earn", 5)];
    expect(pointsCheck([row("2410", 500)], e, "2026-12-15")).toEqual({ gl: 500, subledger: 500, difference: 0 });
    expect(pointsCheck([row("2410", 0)], e, "2026-12-16").subledger).toBe(0);
  });

  it("no points and no ledger is zero, never -0", () => {
    expect(Object.is(pointsCheck([row("2410", -0)], [], "2026-12-15").difference, 0)).toBe(true);
  });
});

describe("pointExpiryBuckets (AC 2)", () => {
  // today 2027-03-01: +30 = 31 Mar, +31 = 1 Apr, +60 = 30 Apr, +61 = 1 May, +90 = 30 May, +91 = 31 May.
  const today = "2027-03-01";
  const lot = (expires: string, points: number, customerId = "a") => pt(`${Number(expires.slice(0, 4)) - 1}${expires.slice(4)}`, customerId, "earn", points);

  it("puts each lot in its bucket at the exact day limits", () => {
    const e = [
      lot("2027-03-01", 1), // expires today: not live
      lot("2027-03-02", 2), // +1
      lot("2027-03-31", 4), // +30
      lot("2027-04-01", 8), // +31
      lot("2027-04-30", 16), // +60
      lot("2027-05-01", 32), // +61
      lot("2027-05-30", 64), // +90
      lot("2027-05-31", 128), // +91
    ];
    expect(pointExpiryBuckets(e, today)).toEqual({ within30: 6, within60: 24, within90: 96, later: 128 });
  });

  it("buckets add up to the live points across customers", () => {
    const e = [lot("2027-03-10", 3, "a"), lot("2027-04-10", 5, "b"), lot("2027-08-10", 7, "c"), lot("2027-02-10", 100, "d")];
    const b = pointExpiryBuckets(e, today);
    expect(b).toEqual({ within30: 3, within60: 5, within90: 0, later: 7 });
    expect(b.within30 + b.within60 + b.within90 + b.later).toBe(pointsCheck([], e, today).subledger / 100);
  });

  it("redemptions use the oldest live lot first", () => {
    const e = [pt("2026-03-10", "a", "earn", 10), pt("2026-06-01", "a", "earn", 20), pt("2026-07-01", "a", "redeem", 15)];
    // the 10 from 10 Mar are used up and 5 of the 20; 15 left, lapsing 1 Jun 2027 (+92)
    expect(pointExpiryBuckets(e, today)).toEqual({ within30: 0, within60: 0, within90: 0, later: 15 });
  });

  it("a redemption after a lot lapsed does not take from it", () => {
    const e = [pt("2025-03-05", "a", "earn", 10), pt("2026-03-20", "a", "earn", 20), pt("2026-04-01", "a", "redeem", 5)];
    // first lot lapsed 5 Mar 2026; the redemption takes from the second, which lapses 20 Mar 2027 (+19)
    expect(pointExpiryBuckets(e, today)).toEqual({ within30: 15, within60: 0, within90: 0, later: 0 });
  });

  it("empty entries give all zeros", () => {
    expect(pointExpiryBuckets([], today)).toEqual({ within30: 0, within60: 0, within90: 0, later: 0 });
  });
});

describe("points still in the return window (E35.5, R9)", () => {
  afterEach(() => setPolicySource(() => ({})));

  it("stay in 2410 and in the expiry buckets whatever the window is", () => {
    const entries = [pt("2026-06-01", "a", "earn", 300), pt("2026-12-01", "a", "earn", 126)];
    for (const window of [0, 15, 365]) {
      setPolicySource(() => ({ "selling.returnWindowDays": window }));
      expect(pointsCheck([row("2410", 42600)], entries, "2026-12-10")).toEqual({ gl: 42600, subledger: 42600, difference: 0 });
      // the 300 lapse on 1 June 2027 (22 days on), the 126 on 1 Dec 2027
      expect(pointExpiryBuckets(entries, "2027-05-10")).toEqual({ within30: 300, within60: 0, within90: 0, later: 126 });
    }
    expect(usablePoints(entries, "a", "2027-05-10", (e) => e.at)).toBe(0); // 365 days: 1 June 2026 waits up to 1 June 2027
  });
});
