// S3.2.5 edges: planSale (till sale) — session, pricing, tenders, points, credit, stock draw.
import { describe, expect, it } from "vitest";
import type { Movement, NewMovement } from "../stock/ledger";
import type { Customer } from "./customer";
import type { CreditEntry } from "./store-credit";
import type { PointEntry } from "./loyalty";
import { CARD_DEMO_REF, POS_REF, STORE_OWNER_ID, planSale, type SaleContext, type SaleInput, type SalePlan } from "./pos-sale";
import { expectedAmounts, type TillSession } from "./till";

const AT = "2026-12-11T10:00:00.000Z";
let n = 0;
const mv = (m: Partial<NewMovement> & { skuId: string; qty: number }): Movement => ({
  at: AT,
  locationId: "loc-bandra",
  state: "ready",
  ownerId: "co-in",
  kind: "opening",
  by: "sys",
  ...m,
  id: `mv-${++n}`,
  createdAt: AT,
  updatedAt: AT,
});
const session: TillSession = { id: "ts1", storeId: "loc-bandra", openedAt: AT, openedBy: "A", float: 1000, status: "open" };
const memberOf = (tier: "member" | "founding", id = "c1"): Customer => ({
  id,
  phone: "+919820012345",
  addresses: [],
  member: { joinedAt: "2026-01-01", via: "store", otpVerifiedAt: "2026-01-01", tier, consent: { whatsapp: true, email: true }, preferredChannel: "whatsapp" },
});
const guest: Customer = { id: "c2", phone: "+919820012346", addresses: [] };
const earned = (customerId: string, points: number): PointEntry => ({ at: "2026-11-01", customerId, kind: "earn", points, ref: "old" });
const issued = (customerId: string, amount: number): CreditEntry => ({ at: "2026-11-01", customerId, kind: "issue", amount, ref: "cn" });

/** MRP 2999, member price 2299 unless overridden. */
const ctx = (over: Partial<SaleContext> = {}): SaleContext => ({
  session,
  styleOf: () => ({ mrp: 2999, memberPrice: 2299 }),
  ledger: [mv({ skuId: "s1", qty: 5 })],
  points: [],
  credit: [],
  ...over,
});
const one = [{ skuId: "s1", qty: 1 }];
const sale = (over: Partial<SaleInput>): SaleInput => ({ id: "sale1", number: "BND/0001", at: AT, by: "A", lines: one, tenders: [], ...over });
const ok = (r: SalePlan) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};
const err = (r: SalePlan) => {
  if (r.ok) throw new Error("expected a refusal");
  return r.error;
};
const cash = (amount: number) => ({ method: "cash" as const, amount });
const card = (amount: number) => ({ method: "card" as const, amount });
const pts = (amount: number) => ({ method: "points" as const, amount });
const credit = (amount: number) => ({ method: "store-credit" as const, amount });

describe("session (AC: no sale without an open session; store from the session)", () => {
  it.each([
    ["no session", undefined],
    ["a closed session", { ...session, status: "closed" as const }],
    ["a reviewed session", { ...session, status: "reviewed" as const }],
  ])("refuses with %s and plans nothing", (_, s) => {
    const r = planSale(sale({ tenders: [cash(2999)] }), ctx({ session: s }));
    expect(err(r)).toMatch(/session/i);
  });

  it("sells at the session's store: another store's session draws that store's stock only", () => {
    const pune: TillSession = { ...session, id: "ts-pune", storeId: "loc-pune" };
    // only Bandra holds stock -> refused at Pune
    expect(err(planSale(sale({ tenders: [cash(2999)] }), ctx({ session: pune })))).toMatch(/Not enough stock/);
    const r = ok(planSale(sale({ tenders: [cash(2999)] }), ctx({ session: pune, ledger: [mv({ skuId: "s1", qty: 5 }), mv({ skuId: "s1", qty: 1, locationId: "loc-pune" })] })));
    expect(r.sale).toMatchObject({ storeId: "loc-pune", sessionId: "ts-pune" });
    expect(r.movements).toEqual([expect.objectContaining({ locationId: "loc-pune", qty: -1 })]);
  });
});

describe("pricing (ADR-034 d4: priceFor, member price for members only, no discount)", () => {
  it("a guest customer pays MRP, not the member price", () => {
    expect(err(planSale(sale({ tenders: [cash(2299)], customer: guest }), ctx()))).toMatch(/do not cover/);
    expect(ok(planSale(sale({ tenders: [cash(2999)], customer: guest }), ctx())).sale.lines[0].unitPrice).toBe(2999);
  });

  it("no customer pays MRP", () => {
    expect(ok(planSale(sale({ tenders: [cash(2999)] }), ctx())).sale.lines[0].unitPrice).toBe(2999);
  });

  it("a member pays MRP when the style has no member price", () => {
    const r = ok(planSale(sale({ tenders: [cash(2999)], customer: memberOf("member") }), ctx({ styleOf: () => ({ mrp: 2999 }) })));
    expect(r.sale.lines[0].unitPrice).toBe(2999);
  });

  it("ignores a smuggled discount or unit price: prices come only from the style", () => {
    const input = sale({ lines: [{ skuId: "s1", qty: 1, unitPrice: 1 } as never], tenders: [cash(2999)] });
    (input as unknown as { discount: number }).discount = 500;
    const r = ok(planSale(input, ctx()));
    expect(r.sale.lines[0].unitPrice).toBe(2999);
    expect(r.sale).not.toHaveProperty("discount");
  });

  it("refuses an unknown SKU", () => {
    expect(err(planSale(sale({ tenders: [cash(2999)] }), ctx({ styleOf: () => undefined })))).toMatch(/Unknown item s1/);
  });
});

describe("tenders: cover, change, card ref", () => {
  it("exactly the total: no change", () => {
    const r = ok(planSale(sale({ tenders: [cash(2999)] }), ctx()));
    expect(r.sale.changeGiven).toBe(0);
    expect(r.sale.tenders).toEqual([{ method: "cash", amount: 2999 }]);
  });

  it("1 paisa short is refused", () => {
    expect(err(planSale(sale({ tenders: [cash(2998.99)] }), ctx()))).toMatch(/do not cover/);
    expect(err(planSale(sale({ tenders: [card(1000), cash(1998.99)] }), ctx()))).toMatch(/do not cover/);
  });

  it("no tenders at all is refused", () => {
    expect(err(planSale(sale({ tenders: [] }), ctx()))).toMatch(/do not cover/);
  });

  it("overpaid by card alone is refused (change only from cash)", () => {
    expect(err(planSale(sale({ tenders: [card(3000)] }), ctx()))).toMatch(/change/i);
  });

  it("change larger than the cash tendered is refused; equal to it is allowed", () => {
    // card 2999 + cash 0.5 -> change 0.5 == cash 0.5: allowed (all the cash comes back)
    expect(ok(planSale(sale({ tenders: [card(2999), cash(0.5)] }), ctx())).sale.changeGiven).toBe(0.5);
    // card 2999.5 + cash 0.5 = 3000 -> change 1 > cash 0.5
    expect(err(planSale(sale({ tenders: [card(2999.5), cash(0.5)] }), ctx()))).toMatch(/change/i);
    // card 2000 + cash 1000 = 3000 -> change 1 <= cash
    const r = ok(planSale(sale({ tenders: [card(2000), cash(1000)] }), ctx()));
    expect(r.sale.changeGiven).toBe(1);
  });

  it("cash overpay gives change in paise without float noise", () => {
    const r = ok(planSale(sale({ tenders: [cash(3000.1)] }), ctx()));
    expect(r.sale.changeGiven).toBe(1.1);
  });

  it("sums same-method tenders into one and keeps paise exact", () => {
    const r = ok(planSale(sale({ tenders: [cash(0.1), cash(0.2)] }), ctx({ styleOf: () => ({ mrp: 0.3 }) })));
    expect(r.sale.tenders).toEqual([{ method: "cash", amount: 0.3 }]);
    expect(r.sale.changeGiven).toBe(0);
    const c = ok(planSale(sale({ tenders: [card(1000), card(1999)] }), ctx()));
    expect(c.sale.tenders).toEqual([{ method: "card", amount: 2999, ref: CARD_DEMO_REF }]);
  });

  it("card gets the demo ref, other methods none", () => {
    const r = ok(planSale(sale({ tenders: [card(1000), cash(1999)] }), ctx()));
    expect(r.sale.tenders.find((t) => t.method === "card")!.ref).toBe("DEMO-APPROVED");
    expect(r.sale.tenders.find((t) => t.method === "cash")).not.toHaveProperty("ref");
  });

  it.each([
    ["zero", 0],
    ["negative", -10],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["3 decimals", 2999.001],
  ])("refuses a %s tender amount", (_, amount) => {
    expect(planSale(sale({ tenders: [cash(2999), { method: "card", amount }] }), ctx()).ok).toBe(false);
  });

  it("refuses an unknown payment method (e.g. upi)", () => {
    expect(err(planSale(sale({ tenders: [{ method: "upi" as never, amount: 2999 }] }), ctx()))).toMatch(/Unknown payment method/);
  });
});

describe("points tender (ADR-034 d6)", () => {
  const m = memberOf("member");

  it("refuses 0.5 rupees of points (not whole points)", () => {
    const r = planSale(sale({ tenders: [pts(0.5), cash(2298.5)], customer: m }), ctx({ points: [earned("c1", 100)] }));
    expect(err(r)).toMatch(/whole points/);
  });

  it("refuses negative points", () => {
    expect(planSale(sale({ tenders: [pts(-1), cash(2300)], customer: m }), ctx({ points: [earned("c1", 100)] })).ok).toBe(false);
  });

  it("refuses points over the balance by one; exactly the balance is fine", () => {
    const points = [earned("c1", 100)];
    expect(err(planSale(sale({ tenders: [pts(101), cash(2198)], customer: m }), ctx({ points })))).toMatch(/100 points/);
    const r = ok(planSale(sale({ tenders: [pts(100), cash(2199)], customer: m }), ctx({ points })));
    expect(r.pointsEntries[0]).toEqual({ at: "2026-12-11", customerId: "c1", kind: "redeem", points: 100, ref: "sale1" });
  });

  it("a guest cannot pay with points even with a balance; no customer is refused too", () => {
    const points = [earned("c2", 5000)];
    expect(err(planSale(sale({ tenders: [pts(2999)], customer: guest }), ctx({ points })))).toMatch(/members/);
    expect(err(planSale(sale({ tenders: [pts(2999)] }), ctx({ points })))).toMatch(/customer/);
  });

  it("another customer's points do not count", () => {
    expect(planSale(sale({ tenders: [pts(2299)], customer: m }), ctx({ points: [earned("c9", 5000)] })).ok).toBe(false);
  });
});

describe("store-credit tender (ADR-034 d6)", () => {
  it("needs a customer", () => {
    expect(err(planSale(sale({ tenders: [credit(2999)] }), ctx({ credit: [issued("c2", 5000)] })))).toMatch(/customer/);
  });

  it("a guest (non-member) customer may spend credit", () => {
    const r = ok(planSale(sale({ tenders: [credit(2999)], customer: guest }), ctx({ credit: [issued("c2", 2999)] })));
    expect(r.creditEntries).toEqual([{ at: "2026-12-11", customerId: "c2", kind: "spend", amount: 2999, ref: "sale1" }]);
    expect(r.pointsEntries).toEqual([]);
  });

  it("refuses credit over the balance by 1 paisa", () => {
    expect(planSale(sale({ tenders: [credit(2999)], customer: guest }), ctx({ credit: [issued("c2", 2998.99)] })).ok).toBe(false);
  });
});

describe("points earned (cash + card − change, ×2 Founding)", () => {
  it("member earns on what stays after change", () => {
    const r = ok(planSale(sale({ tenders: [cash(3000)], customer: memberOf("member") }), ctx()));
    expect(r.sale.changeGiven).toBe(701);
    expect(r.pointsEntries).toEqual([{ at: "2026-12-11", customerId: "c1", kind: "earn", points: 22, ref: "sale1" }]);
  });

  it("Founding: floors to whole points first, then doubles (2299 -> 22 x 2 = 44)", () => {
    const r = ok(planSale(sale({ tenders: [cash(2299)], customer: memberOf("founding") }), ctx()));
    expect(r.pointsEntries.map((e) => e.points)).toEqual([44]);
  });

  it("Founding below one point's worth earns nothing (no zero entry)", () => {
    const r = ok(planSale(sale({ tenders: [cash(99.99)], customer: memberOf("founding") }), ctx({ styleOf: () => ({ mrp: 120, memberPrice: 99.99 }) })));
    expect(r.pointsEntries).toEqual([]);
  });

  it("Founding at exactly 100 rupees earns 2", () => {
    const r = ok(planSale(sale({ tenders: [card(100)], customer: memberOf("founding") }), ctx({ styleOf: () => ({ mrp: 120, memberPrice: 100 }) })));
    expect(r.pointsEntries.map((e) => e.points)).toEqual([2]);
  });

  it("a guest earns nothing", () => {
    expect(ok(planSale(sale({ tenders: [cash(2999)], customer: guest }), ctx())).pointsEntries).toEqual([]);
  });

  it("several mixed tenders: all four methods, change from cash, earn on cash + card − change only", () => {
    const r = ok(
      planSale(
        sale({ tenders: [pts(99), credit(200), card(1000), cash(600), cash(500)], customer: memberOf("member") }),
        ctx({ points: [earned("c1", 99)], credit: [issued("c1", 200)] }),
      ),
    );
    // total 2299, tendered 2399, change 100; earn on 1100 + 1000 - 100 = 2000 -> 20
    expect(r.sale.changeGiven).toBe(100);
    expect(r.sale.tenders).toEqual([
      { method: "cash", amount: 1100 },
      { method: "card", amount: 1000, ref: CARD_DEMO_REF },
      { method: "store-credit", amount: 200 },
      { method: "points", amount: 99 },
    ]);
    expect(r.pointsEntries.map((e) => [e.kind, e.points])).toEqual([
      ["redeem", 99],
      ["earn", 20],
    ]);
    expect(r.creditEntries.map((e) => e.amount)).toEqual([200]);
  });
});

describe("stock (ready at the store, co-in, unbinned then bins, whole pieces)", () => {
  const pay = [cash(20_000)];

  it("qty above store ready is refused; exactly store ready is sold", () => {
    expect(err(planSale(sale({ lines: [{ skuId: "s1", qty: 6 }], tenders: pay }), ctx()))).toMatch(/Not enough stock/);
    const r = ok(planSale(sale({ lines: [{ skuId: "s1", qty: 5 }], tenders: pay }), ctx()));
    expect(r.movements.reduce((s, m) => s + m.qty, 0)).toBe(-5);
  });

  it("no online buffer at the till: the last piece can be sold", () => {
    expect(ok(planSale(sale({ tenders: [cash(2999)] }), ctx({ ledger: [mv({ skuId: "s1", qty: 1 })] }))).movements).toHaveLength(1);
  });

  it("a SKU only in bins is drawn from bins in bin order", () => {
    const ledger = [mv({ skuId: "s1", qty: 2, binId: "B2" }), mv({ skuId: "s1", qty: 3, binId: "B1" })];
    const r = ok(planSale(sale({ lines: [{ skuId: "s1", qty: 4 }], tenders: pay }), ctx({ ledger })));
    expect(r.movements.map((m) => [m.binId, m.qty])).toEqual([
      ["B1", -3],
      ["B2", -1],
    ]);
  });

  it("unbinned stock is drawn before bins", () => {
    const ledger = [mv({ skuId: "s1", qty: 5, binId: "A1" }), mv({ skuId: "s1", qty: 1 })];
    const r = ok(planSale(sale({ lines: [{ skuId: "s1", qty: 3 }], tenders: pay }), ctx({ ledger })));
    expect(r.movements.map((m) => [m.binId, m.qty])).toEqual([
      [undefined, -1],
      ["A1", -2],
    ]);
    expect(r.movements[0]).not.toHaveProperty("binId");
  });

  it("co-sg stock at the store is not sellable", () => {
    const ledger = [mv({ skuId: "s1", qty: 5, ownerId: "co-sg" })];
    expect(err(planSale(sale({ tenders: [cash(2999)] }), ctx({ ledger })))).toMatch(/Not enough stock/);
    const mixed = [mv({ skuId: "s1", qty: 5, ownerId: "co-sg" }), mv({ skuId: "s1", qty: 1 })];
    expect(err(planSale(sale({ lines: [{ skuId: "s1", qty: 2 }], tenders: pay }), ctx({ ledger: mixed })))).toMatch(/Not enough stock/);
    const r = ok(planSale(sale({ tenders: [cash(2999)] }), ctx({ ledger: mixed })));
    expect(r.movements.every((m) => m.ownerId === STORE_OWNER_ID)).toBe(true);
  });

  it("reserved, damaged or on-the-way pieces at the store are not ready", () => {
    const ledger = [mv({ skuId: "s1", qty: 1 }), mv({ skuId: "s1", qty: 9, state: "reserved" }), mv({ skuId: "s1", qty: 9, state: "on-the-way" })];
    expect(err(planSale(sale({ lines: [{ skuId: "s1", qty: 2 }], tenders: pay }), ctx({ ledger })))).toMatch(/Not enough stock/);
  });

  it("duplicate lines of one SKU are merged before the stock check", () => {
    const lines = [{ skuId: "s1", qty: 3 }, { skuId: "s1", qty: 3 }];
    expect(err(planSale(sale({ lines, tenders: pay }), ctx()))).toMatch(/Not enough stock/);
    const r = ok(planSale(sale({ lines: [{ skuId: "s1", qty: 2 }, { skuId: "s1", qty: 3 }], tenders: pay }), ctx()));
    expect(r.sale.lines).toEqual([{ skuId: "s1", qty: 5, unitPrice: 2999 }]);
  });

  it("one short line refuses the whole sale (no partial plan)", () => {
    const r = planSale(sale({ lines: [{ skuId: "s1", qty: 1 }, { skuId: "s2", qty: 1 }], tenders: pay }), ctx());
    expect(err(r)).toMatch(/s2/);
  });

  it("every movement is a whole-piece saleOut, refType pos-sale, ref the sale id, owner co-in, ready", () => {
    const ledger = [mv({ skuId: "s1", qty: 1 }), mv({ skuId: "s1", qty: 4, binId: "B1" })];
    const r = ok(planSale(sale({ lines: [{ skuId: "s1", qty: 3 }], tenders: pay }), ctx({ ledger })));
    for (const m of r.movements) {
      expect(m).toMatchObject({ kind: "sale", refType: POS_REF, refId: "sale1", ownerId: "co-in", state: "ready", locationId: "loc-bandra", at: AT, by: "A" });
      expect(Number.isInteger(m.qty) && m.qty < 0).toBe(true);
    }
  });

  it("an earlier sale already in the ledger reduces what is ready", () => {
    const first = ok(planSale(sale({ lines: [{ skuId: "s1", qty: 4 }], tenders: pay }), ctx()));
    const ledger = [...ctx().ledger, ...first.movements.map((m, i) => ({ ...m, id: `x${i}`, createdAt: AT, updatedAt: AT }))];
    expect(err(planSale(sale({ id: "sale2", lines: [{ skuId: "s1", qty: 2 }], tenders: pay }), ctx({ ledger })))).toMatch(/Not enough stock/);
    expect(ok(planSale(sale({ id: "sale2", tenders: pay }), ctx({ ledger }))).movements).toHaveLength(1);
  });
});

describe("lines", () => {
  it("an empty sale is refused", () => {
    expect(err(planSale(sale({ lines: [], tenders: [cash(1)] }), ctx()))).toMatch(/at least one item/);
  });

  it.each([0, -1, 1.5, Number.NaN])("a qty of %s is refused, even next to a good line", (qty) => {
    const r = planSale(sale({ lines: [{ skuId: "s1", qty: 1 }, { skuId: "s1", qty }], tenders: [cash(20_000)] }), ctx());
    expect(err(r)).toMatch(/whole number/);
  });
});

describe("result shape and purity", () => {
  it("sale has customerId only when a customer is given", () => {
    expect(ok(planSale(sale({ tenders: [cash(2999)] }), ctx())).sale).not.toHaveProperty("customerId");
    expect(ok(planSale(sale({ tenders: [cash(2999)], customer: guest }), ctx())).sale.customerId).toBe("c2");
  });

  it("never mutates its inputs", () => {
    const input = sale({ lines: [{ skuId: "s1", qty: 1 }, { skuId: "s1", qty: 1 }], tenders: [cash(3100), pts(10), credit(500), card(1000)], customer: memberOf("founding") });
    const c = ctx({ ledger: [mv({ skuId: "s1", qty: 1 }), mv({ skuId: "s1", qty: 3, binId: "B1" })], points: [earned("c1", 50)], credit: [issued("c1", 500)] });
    const before = structuredClone({ input, session: c.session, ledger: c.ledger, points: c.points, credit: c.credit });
    const deepFreeze = <T>(o: T): T => {
      if (o && typeof o === "object") {
        Object.values(o).forEach(deepFreeze);
        Object.freeze(o);
      }
      return o;
    };
    deepFreeze(input);
    deepFreeze(c);
    const r = ok(planSale(input, c));
    expect({ input, session: c.session, ledger: c.ledger, points: c.points, credit: c.credit }).toEqual(before);
    expect(r.sale.lines).not.toBe(input.lines);
  });

  it("a planned sale feeds expectedAmounts (float + cash − change)", () => {
    const r = ok(planSale(sale({ tenders: [cash(3000)] }), ctx()));
    expect(expectedAmounts(session, [r.sale])).toEqual({ cash: 1000 + 3000 - 1, card: 0, "store-credit": 0, points: 0 });
  });
});
