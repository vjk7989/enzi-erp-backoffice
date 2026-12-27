import { describe, expect, it } from "vitest";

import type { Book } from "./books";
import { transferDrafts, type TransferContext } from "./bank-transfer";
import { closeClaim, ClaimSchema, goodsClaimValue, postClaimRecovery, raiseClaim, recoverClaim, type Claim, type ClaimInput } from "./claim";
import { ExpenseLineSchema } from "./expense";
import { isMoney, type RateRow } from "./money";
import { advanceProblems } from "./supplier-advance";

const books = [{ companyId: "co-sg", currency: "SGD" }, { companyId: "co-in", currency: "INR" }] as unknown as Book[];
const ctx = { user: { id: "u1", name: "Asha", role: "finance" as const }, at: "2026-12-20T06:00:00.000Z" };
const input: ClaimInput = { source: { type: "receipt", id: "grn-1" }, companyId: "co-sg", against: "Acme Freight", about: "20 kg short", currency: "EUR", value: 400 };
const rates: RateRow[] = [{ from: "EUR", to: "SGD", rate: 1.45, date: "2026-12-01" }];

function raised(over: Partial<ClaimInput> = {}): Claim {
  const r = raiseClaim({ ...input, ...over }, ctx, []);
  if (!r.ok) throw new Error(r.error);
  return { ...r.patch, id: "clm-1", createdAt: ctx.at, updatedAt: ctx.at };
}
function recovered(c: Claim, amount: number): Claim {
  const r = recoverClaim(c, { amount, on: "2026-12-22" }, ctx, "2026-12-27");
  if (!r.ok) throw new Error(r.error);
  return { ...c, ...r.patch };
}
const cells = (c: Claim) => {
  const r = postClaimRecovery({ claim: c, rates, books });
  return "drafts" in r ? r.drafts.flatMap((d) => d.lines.map((l) => [l.account, l.debit, l.credit])) : r;
};

describe("claims", () => {
  it("values 20 kg at EUR 20 as 400", () => {
    expect(goodsClaimValue([{ poLineId: "l1", qty: 20 }], [{ lines: [{ id: "l1", qty: 500, rate: 20 }] }] as never)).toBe(400);
  });
  it("posts example A: EUR 350 at 1.45", () => expect(cells(recovered(raised(), 350))).toEqual([["1100", 50750, 0], ["4200", 0, 50750]]));
  it("posts example B: INR 1,800", () => {
    const c = raised({ source: { type: "incoming-shipment", id: "s1" }, companyId: "co-in", currency: "INR", value: 2100 });
    expect(cells(recovered(c, 1800))).toEqual([["1100", 180000, 0], ["4200", 0, 180000]]);
  });
  it("refuses too much, zero and a future date", () => {
    for (const [amount, on] of [[400.01, "2026-12-22"], [0, "2026-12-22"], [1, "2026-12-28"]] as const) {
      expect(recoverClaim(raised(), { amount, on }, ctx, "2026-12-27").ok).toBe(false);
    }
  });
  it("allows a second claim only after a close", () => {
    const first = raised();
    expect(raiseClaim(input, ctx, [first]).ok).toBe(false);
    const closed = closeClaim(first, "Carrier will not pay", ctx);
    expect(closed.ok && raiseClaim(input, ctx, [{ ...first, ...closed.patch }])).toMatchObject({ ok: true, patch: { number: "CLM-000002" } });
  });
  it("posts nothing while open", () => expect(cells(raised())).toEqual([]));
  it("asks for a missing rate", () => {
    expect(postClaimRecovery({ claim: recovered(raised(), 350), rates: [], books })).toEqual({ refusal: "Add the EUR→SGD rate for 2026-12-22" });
  });
});

describe("amounts with 2 decimals", () => {
  const big = 8388960.87;
  it("accepts a large one and refuses a third decimal", () => {
    expect([isMoney(big), isMoney(0.1 + 0.2), isMoney(0.01)]).toEqual([true, true, true]);
    for (const n of [0.001, 400.005, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(isMoney(n), String(n)).toBe(false);
  });
  it("on a claim and its stored row", () => {
    expect(raiseClaim({ ...input, value: big }, ctx, []).ok).toBe(true);
    expect(ClaimSchema.safeParse(recovered(raised({ value: big }), big)).success).toBe(true);
    expect(ClaimSchema.safeParse({ ...raised(), value: 400.005 }).success).toBe(false);
    expect(ClaimSchema.safeParse({ ...raised(), status: "recovered", recovered: { amount: 0.001, on: "2026-12-22" } }).success).toBe(false);
  });
  it("on a bank transfer, an expense and an advance", () => {
    const accounts = ["a", "b"].map((id) => ({ id, name: id, companyId: "co-in", ledgerCode: id === "a" ? "1100" : "1150" }));
    const transfer = (amount: number) => transferDrafts({ date: "2026-12-20", fromId: "a", toId: "b", amount }, { today: "2026-12-27", number: "TRF-000001", accounts, books, by: "u1", at: ctx.at } as unknown as TransferContext);
    expect(transfer(big).ok).toBe(true);
    expect(transfer(400.005)).toEqual({ ok: false, error: "Use at most 2 decimals." });
    const line = (amount: number) => ExpenseLineSchema.safeParse({ account: "6100", what: "Rent", amount, gstPct: 0 }).success;
    expect([line(big), line(0.001), line(400.005)]).toEqual([true, false, false]);
    const po = { id: "po-1", number: "PO-1", kind: "goods", status: "confirmed", currency: "EUR", fxRate: 90, paymentTerms: "100% advance", lines: [{ id: "l1", qty: 1000, rate: 10000, taxPct: 0, receivedQty: 0, invoicedQty: 0 }], charges: { freight: 0, insurance: 0, duty: 0, other: 0 } } as never;
    const advance = (amount: number) => advanceProblems(po, amount, "2026-12-20", [], "2026-12-27", ctx.user);
    expect(advance(big)).toBeUndefined();
    expect(advance(400.005)).toBe("Enter the advance paid, above zero.");
  });
  it("refuses money that converts to nothing in the book currency", () => {
    const c = recovered(raised({ companyId: "co-sg", currency: "INR", value: 1 }), 0.01);
    expect(postClaimRecovery({ claim: c, rates: [{ from: "INR", to: "SGD", rate: 0.016, date: "2026-12-01" }], books })).toHaveProperty("refusal");
  });
});
