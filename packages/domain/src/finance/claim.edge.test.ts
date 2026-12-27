// E33.6 edge tests (R12 to R16, "Who may do it", section 4): amounts, rights, dates at the boundary, one claim per source, the entry.
import { describe, expect, it } from "vitest";

import { USER_ROLES, type UserRole } from "../masters";
import type { Book } from "./books";
import { ClaimSchema, closeClaim, goodsClaimValue, postClaimRecovery, raiseClaim, recoverClaim, type Claim, type ClaimInput } from "./claim";
import { lockRefusal, moduleOf } from "./locks";
import type { RateRow } from "./money";

const AT = "2026-12-20T06:00:00.000Z";
const TODAY = "2026-12-27";
const as = (role: UserRole) => ({ user: { id: `u-${role}`, name: "Asha", role }, at: AT });
const fin = as("finance");
const books = [{ companyId: "co-sg", currency: "SGD" }, { companyId: "co-in", currency: "INR" }] as unknown as Book[];
const input: ClaimInput = { source: { type: "receipt", id: "grn-1" }, companyId: "co-sg", against: "Acme Freight", about: "20 kg short", currency: "EUR", value: 400 };
const parcel: Partial<ClaimInput> = { source: { type: "parcel", id: "shp-1" }, companyId: "co-in", against: "Fast Courier", about: "Parcel lost", currency: "INR", value: 2100 };

const claim = (over: Partial<Claim> = {}): Claim => ({
  ...input, id: "clm-1", number: "CLM-000001", status: "open", createdAt: AT, updatedAt: AT, history: [{ at: AT, by: "Asha", text: "Claim raised" }], ...over,
});
const paid = (over: Partial<Claim> = {}, amount = 350, on = "2026-12-22") => claim({ status: "recovered", recovered: { amount, on }, ...over });
const errorOf = (r: { ok: boolean; error?: string }) => (r.ok ? "accepted" : r.error);
const recover = (amount: number, on = "2026-12-22", c = claim()) => recoverClaim(c, { amount, on }, fin, TODAY);
const post = (c: Claim, rates: RateRow[] = []) => postClaimRecovery({ claim: c, rates, books });
const eur = (date: string, rate: number): RateRow => ({ from: "EUR", to: "SGD", date, rate });
/** Roles for which the rule says yes. */
const allowed = (ok: (role: UserRole) => boolean) => USER_ROLES.filter(ok).sort();

describe("R13 suggested value", () => {
  it("takes the discount off and adds lines of several orders", () => {
    const pos = [{ lines: [{ id: "a", qty: 500, rate: 20, discountPct: 10 }] }, { lines: [{ id: "b", qty: 40, rate: 12.5 }] }] as never;
    // 20 × 18.00 + 3 × 12.50
    expect(goodsClaimValue([{ poLineId: "a", qty: 20 }, { poLineId: "b", qty: 3 }], pos)).toBe(397.5);
  });

  it("rounds each line, not the total", () => {
    const pos = [{ lines: ["a", "b", "c"].map((id) => ({ id, qty: 9, rate: 0.67 })) }] as never;
    // 0.5 × 0.67 = 0.335, so 0.34 three times; rounding only the total would give 1.01.
    expect(goodsClaimValue(["a", "b", "c"].map((poLineId) => ({ poLineId, qty: 0.5 })), pos)).toBe(1.02);
  });
});

describe("raise: rights, input and one claim per source", () => {
  it("receipt and shipment claims need invoice.match; parcel claims need shipment.update", () => {
    const goods = ["finance", "founder", "sourcing"];
    expect(allowed((r) => raiseClaim(input, as(r), []).ok)).toEqual(goods);
    expect(allowed((r) => raiseClaim({ ...input, source: { type: "incoming-shipment", id: "ish-1" } }, as(r), []).ok)).toEqual(goods);
    expect(allowed((r) => raiseClaim({ ...input, ...parcel }, as(r), []).ok)).toEqual(["founder", "support", "warehouse"]);
  });

  it("accepts 0.01 and refuses zero, minus, not a number and a third decimal", () => {
    expect(raiseClaim({ ...input, value: 0.01 }, fin, []).ok).toBe(true);
    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 0.001, 400.005]) expect(raiseClaim({ ...input, value }, fin, []).ok, String(value)).toBe(false);
  });

  it("accepts a large value that has only 2 decimals", () => {
    expect(errorOf(raiseClaim({ ...input, ...parcel, source: input.source, value: 8388960.87 }, fin, []))).toBe("accepted");
  });

  it("refuses blank text and stores the rest trimmed", () => {
    expect(raiseClaim({ ...input, against: "  " }, fin, []).ok).toBe(false);
    expect(raiseClaim({ ...input, about: " \n" }, fin, []).ok).toBe(false);
    expect(raiseClaim({ ...input, against: " Acme Freight " }, fin, [])).toMatchObject({ ok: true, patch: { against: "Acme Freight", status: "open", number: "CLM-000001" } });
  });

  it("a recovered claim still blocks a second one, even beside an older closed one", () => {
    const all = [claim({ status: "closed" }), paid({ id: "clm-2", number: "CLM-000002" })];
    expect(errorOf(raiseClaim(input, fin, all))).toContain("CLM-000002");
  });

  it("the same id on another kind of source does not block, and the number follows the highest", () => {
    const all = [claim({ number: "CLM-000009", source: { type: "parcel", id: "grn-1" } }), claim({ number: "CLM-000003", status: "closed" })];
    expect(raiseClaim(input, fin, all)).toMatchObject({ ok: true, patch: { number: "CLM-000010" } });
  });
});

describe("R15 money or close", () => {
  it("only finance and the founder may do either, also on a parcel claim", () => {
    const c = claim(parcel);
    expect(allowed((r) => recoverClaim(c, { amount: 1, on: "2026-12-22" }, as(r), TODAY).ok)).toEqual(["finance", "founder"]);
    expect(allowed((r) => closeClaim(c, "Refused", as(r)).ok)).toEqual(["finance", "founder"]);
  });

  it("accepts one cent and the full value; refuses one cent more, zero, minus and a third decimal", () => {
    for (const n of [0.01, 400]) expect(recover(n), String(n)).toMatchObject({ ok: true, patch: { status: "recovered", recovered: { amount: n } } });
    for (const n of [400.01, 0, -5, Number.NaN, 399.999]) expect(recover(n).ok, String(n)).toBe(false);
  });

  it("accepts today and refuses tomorrow, an empty date and a day that does not exist", () => {
    expect(recover(1, TODAY).ok).toBe(true);
    for (const on of ["2026-12-28", "", "2026-12-32", "22/12/2026"]) expect(recover(1, on).ok, on).toBe(false);
  });

  it("accepts the local day the claim was raised, just after and just before midnight, and refuses the day before", () => {
    for (const createdAt of [new Date(2026, 11, 20, 0, 10), new Date(2026, 11, 20, 23, 50)].map((d) => d.toISOString())) {
      expect(recover(1, "2026-12-20", claim({ createdAt })).ok, createdAt).toBe(true);
      expect(recover(1, "2026-12-19", claim({ createdAt })).ok, createdAt).toBe(false);
    }
  });

  it("a second click changes nothing: an ended claim takes no money and cannot be closed", () => {
    for (const c of [paid(), claim({ status: "closed", closeReason: "Refused" })]) {
      expect(recover(1, "2026-12-22", c).ok, c.status).toBe(false);
      expect(closeClaim(c, "Again", fin).ok, c.status).toBe(false);
    }
  });

  it("closing needs a reason that is not blank, and keeps the history", () => {
    expect(closeClaim(claim(), "   ", fin).ok).toBe(false);
    const r = closeClaim(claim(), " Too late ", fin);
    expect(r).toMatchObject({ ok: true, patch: { status: "closed", closeReason: "Too late" } });
    expect(r.ok && r.patch.history).toHaveLength(2);
    expect(r.ok && "recovered" in r.patch).toBe(false);
  });
});

describe("the entry", () => {
  it("example A: dated the day the money came, one key, and only the bank line keeps the EUR", () => {
    expect(post(paid(), [eur("2026-12-01", 1.45)])).toEqual({
      drafts: [{
        companyId: "co-sg", date: "2026-12-22", memo: expect.stringContaining("CLM-000001"),
        source: { type: "claim-recovery", id: "clm-1", key: "claim-recovery:clm-1" },
        lines: [{ account: "1100", debit: 50750, credit: 0, fx: { currency: "EUR", amount: 35000 } }, { account: "4200", debit: 0, credit: 50750 }],
      }],
    });
  });

  it("example B: same currency needs no rate and carries no foreign amount", () => {
    const r = post(paid(parcel, 1800));
    expect("drafts" in r && r.drafts[0]!.lines).toEqual([{ account: "1100", debit: 180000, credit: 0 }, { account: "4200", debit: 0, credit: 180000 }]);
  });

  it("uses the rate of the day the money came, not a later one, and rounds half a cent up on both sides", () => {
    const r = post(paid({}, 1.1), [eur("2026-12-23", 1.6), eur("2026-12-22", 1.45), eur("2026-12-20", 1.3)]);
    // 1.10 × 1.45 = 1.595
    expect("drafts" in r && r.drafts[0]!.lines.map((l) => [l.debit, l.credit])).toEqual([[160, 0], [0, 160]]);
    expect(post(paid(), [eur("2026-12-23", 1.45)])).toEqual({ refusal: "Add the EUR→SGD rate for 2026-12-22" });
  });

  it("a closed claim posts nothing, and a company without a book is refused", () => {
    expect(post(claim({ status: "closed", closeReason: "Refused" }))).toEqual({ drafts: [] });
    expect(post(paid({ companyId: "co-xx" }))).toHaveProperty("refusal");
  });

  it("a money lock stops it on the lock date and not the day after", () => {
    expect(moduleOf("claim-recovery")).toBe("money");
    const locks = [{ companyId: "co-sg", module: "money" as const, through: "2026-12-22", history: [] }];
    const entry = (date: string) => ({ companyId: "co-sg", date, source: { type: "claim-recovery", id: "clm-1", key: "claim-recovery:clm-1" } });
    expect(lockRefusal(locks, entry("2026-12-22"), "ENZI Singapore")).toBeDefined();
    expect(lockRefusal(locks, entry("2026-12-23"), "ENZI Singapore")).toBeUndefined();
  });
});

describe("the stored row", () => {
  it("reads a good row, refuses a value of zero and a value with a third decimal", () => {
    expect(ClaimSchema.safeParse(paid()).success).toBe(true);
    expect(ClaimSchema.safeParse(claim({ value: 0 })).success).toBe(false);
    expect(ClaimSchema.safeParse(claim({ value: 400.005 })).success).toBe(false);
  });
});
