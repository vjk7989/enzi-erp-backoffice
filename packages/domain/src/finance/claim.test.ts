import { describe, expect, it } from "vitest";

import type { Book } from "./books";
import { closeClaim, goodsClaimValue, postClaimRecovery, raiseClaim, recoverClaim, type Claim, type ClaimInput } from "./claim";
import type { RateRow } from "./money";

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
