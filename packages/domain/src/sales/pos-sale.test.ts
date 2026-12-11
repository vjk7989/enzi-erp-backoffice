import { describe, expect, it } from "vitest";
import type { Movement, NewMovement } from "../stock/ledger";
import type { Customer } from "./customer";
import { planSale, type SaleContext } from "./pos-sale";
import type { TillSession } from "./till";

const AT = "2026-12-11T10:00:00.000Z";
const stamp = (m: NewMovement, n: number): Movement => ({ ...m, id: `mv-${n}`, createdAt: AT, updatedAt: AT });
const stock = (skuId: string, qty: number, locationId = "loc-bandra"): Movement =>
  stamp({ at: AT, skuId, locationId, state: "ready", ownerId: "co-in", qty, kind: "opening", by: "sys" }, Math.random());
const session: TillSession = { id: "ts1", storeId: "loc-bandra", openedAt: AT, openedBy: "A", float: 1000, status: "open" };
const member = (tier: "member" | "founding"): Customer => ({
  id: "c1", phone: "+919820012345", addresses: [],
  member: { joinedAt: "2026-01-01", via: "store", otpVerifiedAt: "2026-01-01", tier, consent: { whatsapp: true, email: true }, preferredChannel: "whatsapp" },
});
const guest: Customer = { id: "c2", phone: "+919820012346", addresses: [] };
const ctx = (over: Partial<SaleContext> = {}): SaleContext => ({
  session,
  styleOf: () => ({ mrp: 2999, memberPrice: 2299 }),
  ledger: [stock("s1", 5)],
  points: [],
  credit: [],
  ...over,
});
const base = { id: "sale1", number: "BND/0001", at: AT, by: "A" };

describe("planSale", () => {
  it("sells at MRP for a guest, whole pieces out of ready, owner co-in", () => {
    const r = planSale({ ...base, lines: [{ skuId: "s1", qty: 2 }], tenders: [{ method: "cash", amount: 6000 }], customer: guest }, ctx());
    if (!r.ok) throw new Error(r.error);
    expect(r.sale.lines[0].unitPrice).toBe(2999);
    expect(r.sale.changeGiven).toBe(2);
    expect(r.movements).toHaveLength(1);
    expect(r.movements[0]).toMatchObject({ kind: "sale", state: "ready", qty: -2, ownerId: "co-in", locationId: "loc-bandra" });
    expect(r.pointsEntries).toEqual([]);
  });

  it("uses the member price and earns on cash + card only, Founding at 2x", () => {
    const r = planSale(
      { ...base, lines: [{ skuId: "s1", qty: 1 }], tenders: [{ method: "card", amount: 2299 }], customer: member("founding") },
      ctx(),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.sale.lines[0].unitPrice).toBe(2299);
    expect(r.sale.tenders[0].ref).toBe("DEMO-APPROVED");
    expect(r.pointsEntries).toEqual([{ at: "2026-12-11", customerId: "c1", kind: "earn", points: 44, ref: "sale1" }]);
  });

  it("refuses payments that do not cover the total", () => {
    const r = planSale({ ...base, lines: [{ skuId: "s1", qty: 1 }], tenders: [{ method: "cash", amount: 100 }] }, ctx());
    expect(r.ok).toBe(false);
  });

  it("refuses points or credit without a customer or beyond the balance", () => {
    const line = [{ skuId: "s1", qty: 1 }];
    expect(planSale({ ...base, lines: line, tenders: [{ method: "points", amount: 2999 }] }, ctx()).ok).toBe(false);
    expect(planSale({ ...base, lines: line, tenders: [{ method: "store-credit", amount: 2999 }], customer: guest }, ctx()).ok).toBe(false);
    const r = planSale({ ...base, lines: line, tenders: [{ method: "points", amount: 2299 }], customer: member("member") }, ctx());
    expect(r.ok).toBe(false);
  });

  it("pays with points and credit, earning nothing on them", () => {
    const r = planSale(
      { ...base, lines: [{ skuId: "s1", qty: 1 }], tenders: [{ method: "points", amount: 299 }, { method: "store-credit", amount: 2000 }], customer: member("member") },
      ctx({
        points: [{ at: "2026-11-01", customerId: "c1", kind: "earn", points: 500, ref: "x" }],
        credit: [{ at: "2026-11-01", customerId: "c1", kind: "issue", amount: 2000, ref: "r" }],
      }),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.pointsEntries.map((e) => e.kind)).toEqual(["redeem"]);
    expect(r.creditEntries).toHaveLength(1);
  });

  it("refuses when short of stock, and ignores online-buffer (all ready is sellable) and other stores", () => {
    const l = [{ skuId: "s1", qty: 5 }];
    const t = [{ method: "cash" as const, amount: 20000 }];
    expect(planSale({ ...base, lines: l, tenders: t, customer: guest }, ctx()).ok).toBe(true);
    const r = planSale({ ...base, lines: [{ skuId: "s1", qty: 6 }], tenders: [{ method: "cash", amount: 20000 }] }, ctx({ ledger: [stock("s1", 5), stock("s1", 9, "loc-pune")] }));
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.error).toMatch(/Not enough stock/);
  });

  it("needs an open session", () => {
    const l = [{ skuId: "s1", qty: 1 }];
    const t = [{ method: "cash" as const, amount: 3000 }];
    expect(planSale({ ...base, lines: l, tenders: t }, ctx({ session: undefined })).ok).toBe(false);
    expect(planSale({ ...base, lines: l, tenders: t }, ctx({ session: { ...session, status: "closed" } })).ok).toBe(false);
  });
});
