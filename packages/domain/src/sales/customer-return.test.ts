import { describe, expect, it } from "vitest";
import { balances, validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import type { Customer } from "./customer";
import {
  CustomerReturnSchema,
  RETURN_REASONS,
  RETURN_REASON_LABELS,
  approve,
  decline,
  inspect,
  markInTransit,
  planExchange,
  receive,
  refund,
  requestReturn,
  returnableQty,
  startRto,
  startLost,
  startStoreReturn,
  type CustomerReturn,
  type ReturnLine,
  type ReturnOrder,
} from "./customer-return";
import type { PointEntry } from "./loyalty";

const AT = "2026-12-11T10:00:00.000Z";
const ctx = { at: AT, today: "2026-12-11", by: "Neha" };
const customer: Customer = { id: "c1", phone: "+919820012345", addresses: [], member: { joinedAt: "2026-01-01", via: "online", otpVerifiedAt: "2026-01-01", tier: "member", consent: { whatsapp: true, email: false }, preferredChannel: "whatsapp" } };
const line = (skuId: string, qty: number, over = {}) => ({ skuId, qty, unitPrice: 1000, reservedQty: 0, shippedQty: qty, cancelledQty: 0, returnedQty: 0, ...over });
const order = (over: Partial<ReturnOrder> = {}): ReturnOrder => ({
  id: "o1",
  number: "ENZ-100245",
  customerId: "c1",
  lines: [line("s1", 3), line("s2", 1)],
  payment: { method: "upi", gatewayRef: "DEMO-PAY-1", paidAt: AT, amount: 4000, storeCredit: 0, points: 0 },
  ...over,
});
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error((r as never as { error: string }).error);
  return r as Extract<T, { ok: true }>;
};
const err = (r: { ok: boolean }) => (r as { ok: false; error: string }).error;
const L = (skuId: string, qty: number, reason: ReturnLine["reason"] = "defect"): ReturnLine => ({ skuId, qty, reason });
const web = (lines = [L("s1", 2)], o = order()) => ok(requestReturn(o, { id: "r1", lines, deliveredOn: "2026-12-05" }, ctx));
const at = (r: CustomerReturn, status: CustomerReturn["status"], over: Partial<CustomerReturn> = {}): CustomerReturn => ({ ...r, status, ...over });
const stamp = (ms: NewMovement[]): Movement[] => ms.map((m, i) => ({ ...m, id: `m${i}`, createdAt: AT, updatedAt: AT }));

describe("request, window and returnable qty", () => {
  it("returnable = shipped - returned", () => {
    expect(returnableQty({ shippedQty: 3, returnedQty: 1 })).toBe(2);
    expect(returnableQty({ shippedQty: 0, returnedQty: 0 })).toBe(0);
  });

  it("creates a requested web return and claims the pieces on the order line", () => {
    const r = web();
    expect(r.ret).toMatchObject({ type: "web", status: "requested", locationId: "loc-bhiwandi", customerId: "c1", orderNumber: "ENZ-100245" });
    expect(r.orderPatch.lines.map((l) => l.returnedQty)).toEqual([2, 0]);
  });

  it("refuses more than is returnable, counting earlier claims and repeated SKUs", () => {
    expect(err(requestReturn(order(), { id: "r", lines: [L("s1", 4)], deliveredOn: "2026-12-05" }, ctx))).toMatch(/Only 3/);
    expect(err(requestReturn(order(), { id: "r", lines: [L("s1", 2), L("s1", 2)], deliveredOn: "2026-12-05" }, ctx))).toMatch(/Only 3/);
    const o = order({ lines: [line("s1", 3, { returnedQty: 2 })] });
    expect(err(requestReturn(o, { id: "r", lines: [L("s1", 2)], deliveredOn: "2026-12-05" }, ctx))).toMatch(/Only 1/);
  });

  it("refuses empty, fractional, unknown SKU and bad reason", () => {
    const go = (lines: ReturnLine[]) => err(requestReturn(order(), { id: "r", lines, deliveredOn: "2026-12-05" }, ctx));
    expect(go([])).toMatch(/Choose/);
    expect(go([L("s1", 1.5)])).toMatch(/whole/);
    expect(go([L("s1", 0)])).toMatch(/whole/);
    expect(go([L("zz", 1)])).toMatch(/not on the order/);
    expect(go([{ skuId: "s1", qty: 1, reason: "nope" as never }])).toMatch(/reason/);
  });

  it("allows the last day of the window and refuses the day after", () => {
    const d = (n: number) => new Date(Date.parse("2026-12-11T00:00:00Z") - n * 86_400_000).toISOString().slice(0, 10);
    expect(requestReturn(order(), { id: "r", lines: [L("s1", 1)], deliveredOn: d(15) }, ctx).ok).toBe(true);
    expect(err(requestReturn(order(), { id: "r", lines: [L("s1", 1)], deliveredOn: d(16) }, ctx))).toMatch(/15 days/);
  });

  it("RTO and store returns have no window", () => {
    expect(startRto(order(), { id: "r", lines: [L("s1", 1, "other")] }).ok).toBe(true);
    expect(startStoreReturn(order(), { id: "r", lines: [L("s1", 1)], storeId: "loc-store-bandra" }, customer, ctx).ok).toBe(true);
  });
});

describe("status transitions", () => {
  it("web: requested -> approved -> in-transit -> received -> inspected -> refunded", () => {
    let r = web().ret;
    expect(ok(approve(r)).patch.status).toBe("approved");
    r = at(r, "approved");
    expect(ok(markInTransit(r)).patch.status).toBe("in-transit");
    r = at(r, "in-transit");
    expect(ok(receive(r, customer, ctx)).patch.status).toBe("received");
    r = at(r, "received");
    expect(ok(inspect(r, [{ skuId: "s1", ready: 2, rework: 0, rejected: 0 }], ctx)).patch.status).toBe("inspected");
  });

  it("decline needs a reason, frees the pieces and ends the return", () => {
    const o = order();
    const w = web([L("s1", 2)], o);
    const o2 = { ...o, lines: w.orderPatch.lines };
    expect(err(decline(o2, w.ret, "  "))).toMatch(/why/);
    const d = ok(decline(o2, w.ret, " Worn "));
    expect(d.patch).toEqual({ status: "declined", declineReason: "Worn" });
    expect(d.orderPatch.lines[0].returnedQty).toBe(0);
    expect(err(markInTransit(at(w.ret, "declined")))).toMatch(/approved/);
  });

  it("refuses every out-of-order step", () => {
    const r = web().ret;
    expect(err(markInTransit(r))).toMatch(/approved/);
    expect(err(receive(r, customer, ctx))).toMatch(/in-transit/);
    expect(err(inspect(r, [], ctx))).toMatch(/received/);
    expect(err(refund(order(), r, { earlier: [], points: [], customer, sku: () => ({ hsn: "6109", description: "Tee" }) }, ctx))).toMatch(/inspected/);
    expect(err(approve(at(r, "approved")))).toMatch(/requested/);
    expect(err(decline(order(), at(r, "approved"), "x"))).toMatch(/requested/);
    expect(err(receive(at(r, "received"), customer, ctx))).toMatch(/in-transit/);
  });

  it("RTO and store returns skip approval and decline", () => {
    const rto = ok(startRto(order(), { id: "r", lines: [L("s1", 1, "other")] })).ret;
    expect(rto.status).toBe("in-transit");
    expect(err(approve(rto))).toMatch(/web/);
    expect(err(decline(order(), rto, "x"))).toMatch(/web/);
    const st = ok(startStoreReturn(order(), { id: "r", lines: [L("s1", 1)], storeId: "loc-store-bandra" }, customer, ctx)).ret;
    expect(st.status).toBe("received");
    expect(err(receive(at(st, "in-transit"), customer, ctx))).toMatch(/store return/);
  });
});

describe("receive movements", () => {
  it("web and RTO land at Bhiwandi, awaiting inspection, owner co-in, no bin", () => {
    for (const r of [at(web().ret, "in-transit"), ok(startRto(order(), { id: "r2", lines: [L("s1", 2, "other")] })).ret]) {
      const x = ok(receive(r, customer, ctx));
      expect(x.movements).toHaveLength(1);
      expect(x.movements[0]).toMatchObject({ kind: "sale-return", state: "awaiting-inspection", qty: 2, locationId: "loc-bhiwandi", ownerId: "co-in", refType: "customer-return", refId: r.id });
      expect(x.movements[0].binId).toBeUndefined();
      expect(x.messages[0]).toMatchObject({ event: "return-received", customerId: "c1" });
      expect(validateMovementBatch([], x.movements)).toEqual([]);
    }
  });

  it("uses the returns-zone bin when given", () => {
    const x = ok(receive(at(web().ret, "in-transit"), customer, ctx, "RET-01"));
    expect(x.movements[0].binId).toBe("RET-01");
    expect(x.patch).toEqual({ status: "received", binId: "RET-01" });
  });

  it("a store return is received at its store at once", () => {
    const x = ok(startStoreReturn(order(), { id: "r", lines: [L("s1", 1), L("s2", 1)], storeId: "loc-store-bandra", returnsBinId: "RZ-1" }, customer, ctx));
    expect(x.movements.map((m) => [m.skuId, m.locationId, m.binId, m.state, m.ownerId])).toEqual([
      ["s1", "loc-store-bandra", "RZ-1", "awaiting-inspection", "co-in"],
      ["s2", "loc-store-bandra", "RZ-1", "awaiting-inspection", "co-in"],
    ]);
    expect(x.ret.binId).toBe("RZ-1");
    expect(x.orderPatch.lines.map((l) => l.returnedQty)).toEqual([1, 1]);
  });
});

describe("inspect", () => {
  const received = () => at(web([L("s1", 2), L("s2", 1)]).ret, "received", { binId: "RET-01" });
  const ledgerAfter = (r: CustomerReturn) => stamp(ok(receive(at(r, "in-transit"), customer, ctx, "RET-01")).movements);

  it("pairs state changes out of awaiting-inspection and the ledger ends in the chosen states", () => {
    const r = received();
    const x = ok(inspect(r, [{ skuId: "s1", ready: 1, rework: 0, rejected: 1 }, { skuId: "s2", ready: 0, rework: 1, rejected: 0 }], ctx));
    expect(x.movements.every((m) => m.kind === "state-change" && m.binId === "RET-01" && m.locationId === "loc-bhiwandi")).toBe(true);
    const ledger = [...ledgerAfter(r), ...stamp(x.movements)];
    const by = (sku: string, state: string) => balances(ledger, { skuId: sku, state: state as never }).reduce((s, b) => s + b.qty, 0);
    expect(by("s1", "ready")).toBe(1);
    expect(by("s1", "rejected")).toBe(1);
    expect(by("s1", "awaiting-inspection")).toBe(0);
    expect(by("s2", "rework")).toBe(1);
  });

  it("total inspected must equal total received, per SKU", () => {
    const r = received();
    expect(err(inspect(r, [{ skuId: "s1", ready: 1, rework: 0, rejected: 0 }, { skuId: "s2", ready: 1, rework: 0, rejected: 0 }], ctx))).toMatch(/all 2/);
    expect(err(inspect(r, [{ skuId: "s1", ready: 3, rework: 0, rejected: 0 }, { skuId: "s2", ready: 1, rework: 0, rejected: 0 }], ctx))).toMatch(/all 2/);
    expect(err(inspect(r, [{ skuId: "s1", ready: 2, rework: 0, rejected: 0 }], ctx))).toMatch(/s2 too/);
  });

  it("refuses unknown SKU, duplicates, fractions and negatives", () => {
    const r = received();
    const full = [{ skuId: "s1", ready: 2, rework: 0, rejected: 0 }, { skuId: "s2", ready: 1, rework: 0, rejected: 0 }];
    expect(err(inspect(r, [...full, { skuId: "zz", ready: 1, rework: 0, rejected: 0 }], ctx))).toMatch(/not part/);
    expect(err(inspect(r, [...full, full[0]], ctx))).toMatch(/twice/);
    expect(err(inspect(r, [{ skuId: "s1", ready: 2.5, rework: -0.5, rejected: 0 }, full[1]], ctx))).toMatch(/whole/);
    expect(err(inspect(r, [{ skuId: "s1", ready: 3, rework: -1, rejected: 0 }, full[1]], ctx))).toMatch(/whole/);
  });
});

const sku = () => ({ hsn: "6109", description: "Pace Tee" });
const inspected = (r: CustomerReturn) => at(r, "inspected");

describe("refund", () => {
  it("credits the net price of a promoted line", () => {
    const o = order({ lines: [{ ...line("s1", 2), unitPrice: 900, listPrice: 1000, promotionId: "promo-x" } as never], payment: { method: "upi", gatewayRef: "DEMO-PAY-1", paidAt: AT, amount: 1800, storeCredit: 0, points: 0 } });
    const x = ok(refund(o, inspected(web([L("s1", 2)], o).ret), { earlier: [], points: [], customer, sku }, ctx));
    expect(x.amount).toBe(1800);
    expect(x.creditNoteLines).toEqual([{ skuId: "s1", hsn: "6109", description: "Pace Tee", qty: 2, unitPrice: 900 }]);
  });
  it("credits the paid value, no fee, with credit-note lines and messages", () => {
    const o = order();
    const x = ok(refund(o, inspected(web([L("s1", 2)], o).ret), { earlier: [], points: [], customer, sku }, ctx));
    expect(x.amount).toBe(2000);
    expect(x.creditEntry).toEqual({ at: "2026-12-11", customerId: "c1", kind: "issue", amount: 2000, ref: "r1" });
    expect(x.creditNoteLines).toEqual([{ skuId: "s1", hsn: "6109", description: "Pace Tee", qty: 2, unitPrice: 1000 }]);
    expect(x.messages[0]).toMatchObject({ event: "refund-issued" });
    expect(x.messages[0].text).toContain("2,000");
    expect(x.patch).toEqual({ status: "refunded", refund: { value: 2000, amount: 2000 } });
    expect(x.pointEntries).toEqual([]);
  });

  it("pays back pro rata when the order used points; points reversed and restored", () => {
    // order 4000 = 3000 UPI + 1000 points; 30 points earned on the 3000
    const o = order({ payment: { method: "upi", gatewayRef: "DEMO-PAY-1", paidAt: AT, amount: 3000, storeCredit: 0, points: 1000 } });
    const points: PointEntry[] = [
      { at: "2026-12-01", customerId: "c1", kind: "earn", points: 30, ref: "ENZ-100245" },
      { at: "2026-12-01", customerId: "c1", kind: "redeem", points: 1000, ref: "ENZ-100245" },
    ];
    const x = ok(refund(o, inspected(web([L("s1", 2)], o).ret), { earlier: [], points, customer, sku }, ctx));
    expect(x.amount).toBe(1500);
    expect(x.pointEntries.map((e) => [e.kind, e.points])).toEqual([["reverse", 15], ["restore", 500]]);
  });

  it("store credit paid counts as paid money", () => {
    const o = order({ payment: { method: "upi", gatewayRef: "DEMO-PAY-1", paidAt: AT, amount: 2000, storeCredit: 2000, points: 0 } });
    expect(ok(refund(o, inspected(web([L("s1", 1)], o).ret), { earlier: [], points: [], customer, sku }, ctx)).amount).toBe(1000);
  });

  it("partial returns add up to exactly the paid value", () => {
    const o = order({ lines: [line("s1", 3)], payment: { method: "upi", gatewayRef: "DEMO-PAY-1", paidAt: AT, amount: 1000, storeCredit: 0, points: 2000 } });
    const parts = [1, 1, 1].map((_, k) => ok(requestReturn(o, { id: `r${k}`, lines: [L("s1", 1)], deliveredOn: "2026-12-05" }, ctx)).ret);
    let earlier: CustomerReturn[] = [];
    let total = 0;
    for (const p of parts) {
      const x = ok(refund(o, inspected(p), { earlier, points: [], customer, sku }, ctx));
      total = Math.round((total + x.amount) * 100) / 100;
      earlier = [...earlier, { ...p, status: "refunded", refund: x.patch.refund }];
    }
    expect(total).toBe(1000);
  });

  it("RTO refunds the whole paid value of the lines", () => {
    const o = order();
    const rto = ok(startRto(o, { id: "r9", lines: [L("s1", 3, "other"), L("s2", 1, "other")] })).ret;
    const x = ok(refund(o, inspected(rto), { earlier: [], points: [], customer, sku }, ctx));
    expect(x.amount).toBe(4000);
    expect(x.creditNoteLines.map((l) => l.qty)).toEqual([3, 1]);
  });

  it("refuses an unknown item for the credit note; nothing is refunded", () => {
    const o = order();
    expect(err(refund(o, inspected(web([L("s1", 1)], o).ret), { earlier: [], points: [], customer, sku: () => undefined }, ctx))).toMatch(/known/);
  });

  it("a fully points-paid order gives no credit and no message", () => {
    const o = order({ payment: { method: "upi", gatewayRef: "DEMO-PAY-1", paidAt: AT, amount: 0, storeCredit: 0, points: 4000 } });
    const x = ok(refund(o, inspected(web([L("s1", 1)], o).ret), { earlier: [], points: [], customer, sku }, ctx));
    expect(x.amount).toBe(0);
    expect(x.creditEntry).toBeNull();
    expect(x.messages).toEqual([]);
  });
});

describe("planExchange", () => {
  const refunded = (r = web().ret) => at(r, "refunded");
  const credit = (amount: number) => [{ at: "2026-12-11", customerId: "c1", kind: "issue" as const, amount, ref: "r1" }];

  it("pays from credit first, then a demo payment for the rest", () => {
    const x = ok(planExchange(refunded(), credit(2000), { items: [{ skuId: "s9", qty: 3, unitPrice: 1000 }], method: "upi" }));
    expect(x.draft).toMatchObject({ customerId: "c1", exchangeOfReturnId: "r1", total: 3000, storeCredit: 2000, payNow: { method: "upi", amount: 1000 } });
  });

  it("credit covering everything needs no payment or method", () => {
    const x = ok(planExchange(refunded(), credit(2000), { items: [{ skuId: "s9", qty: 1, unitPrice: 1000 }] }));
    expect(x.draft).toMatchObject({ storeCredit: 1000, payNow: null });
  });

  it("refuses before the refund, with no items, bad qty, or no method for the rest", () => {
    const item = { skuId: "s9", qty: 1, unitPrice: 1000 };
    expect(err(planExchange(at(web().ret, "inspected"), credit(2000), { items: [item] }))).toMatch(/refund/);
    expect(err(planExchange(refunded(), credit(2000), { items: [] }))).toMatch(/Choose/);
    expect(err(planExchange(refunded(), credit(2000), { items: [{ ...item, qty: 0 }] }))).toMatch(/whole/);
    expect(err(planExchange(refunded(), credit(500), { items: [item] }))).toMatch(/how to pay/);
  });
});

describe("inputs are never mutated", () => {
  it("leaves order, return, ledgers and inputs as they were", () => {
    const o = order();
    const w = ok(requestReturn(o, { id: "r1", lines: [L("s1", 2)], deliveredOn: "2026-12-05" }, ctx));
    const snap = JSON.stringify([o, w.ret]);
    const frozen = structuredClone([o, w.ret]);
    const points: PointEntry[] = [{ at: "2026-12-01", customerId: "c1", kind: "earn", points: 30, ref: "ENZ-100245" }];
    const results = [{ skuId: "s1", ready: 2, rework: 0, rejected: 0 }];
    const pSnap = JSON.stringify([points, results]);
    decline({ lines: w.orderPatch.lines }, w.ret, "no");
    receive(at(w.ret, "in-transit"), customer, ctx);
    inspect(at(w.ret, "received"), results, ctx);
    refund(o, at(w.ret, "inspected"), { earlier: [], points, customer, sku }, ctx);
    startStoreReturn(o, { id: "x", lines: [L("s1", 1)], storeId: "st" }, customer, ctx);
    expect(JSON.stringify([o, w.ret])).toBe(snap);
    expect([o, w.ret]).toEqual(frozen);
    expect(JSON.stringify([points, results])).toBe(pSnap);
  });
});

describe("CustomerReturnSchema", () => {
  const stampRec = (r: CustomerReturn) => ({ ...r, createdAt: AT, updatedAt: AT });
  it("accepts every record the functions produce", () => {
    const o = order();
    const w = web();
    const rto = ok(startRto(o, { id: "r2", lines: [L("s1", 1, "other")] })).ret;
    const st = ok(startStoreReturn(o, { id: "r3", lines: [L("s1", 1)], storeId: "loc-store-bandra", returnsBinId: "RZ-1" }, customer, ctx)).ret;
    const insp = { ...at(w.ret, "inspected"), ...ok(inspect(at(w.ret, "received"), [{ skuId: "s1", ready: 2, rework: 0, rejected: 0 }], ctx)).patch };
    const ref = { ...at(w.ret, "refunded"), ...ok(refund(o, at(w.ret, "inspected"), { earlier: [], points: [], customer, sku }, ctx)).patch };
    const dec = { ...w.ret, ...ok(decline({ lines: w.orderPatch.lines }, w.ret, "Worn")).patch };
    for (const r of [w.ret, rto, st, insp, ref, dec]) expect(CustomerReturnSchema.safeParse(stampRec(r)).success).toBe(true);
  });
  it("rejects a bad status and a fractional qty; every reason has a label", () => {
    expect(CustomerReturnSchema.safeParse(stampRec({ ...web().ret, status: "nope" as never })).success).toBe(false);
    expect(CustomerReturnSchema.safeParse(stampRec({ ...web().ret, lines: [{ skuId: "s1", qty: 1.5, reason: "defect" }] })).success).toBe(false);
    for (const k of RETURN_REASONS) expect(RETURN_REASON_LABELS[k]).toBeTruthy();
  });
});

describe("guards", () => {
  it("refuses a delivery date that is not a real day", () => {
    for (const d of ["", "2026-02-30", "11/12/2026", "soon", "2026-13-01"]) expect(err(requestReturn(order(), { id: "r", lines: [L("s1", 1)], deliveredOn: d }, ctx))).toMatch(/real/);
    expect(err(requestReturn(order(), { id: "r", lines: [L("s1", 1)], deliveredOn: "2026-12-05" }, { ...ctx, today: "bad" }))).toMatch(/real/);
  });
  it("an all-free order refunds nothing, without NaN", () => {
    const o = order({ lines: [line("s1", 1, { unitPrice: 0 })], payment: { method: "upi", gatewayRef: "DEMO-PAY-1", paidAt: AT, amount: 0, storeCredit: 0, points: 0 } });
    const x = ok(refund(o, inspected(web([L("s1", 1)], o).ret), { earlier: [], points: [], customer, sku }, ctx));
    expect(x.amount).toBe(0);
    expect(x.creditEntry).toBeNull();
    expect(x.pointEntries).toEqual([]);
  });
  it("decline refuses when the order no longer holds the claim", () => {
    expect(err(decline(order(), web().ret, "no"))).toMatch(/no longer claimed/);
  });
});

describe("why returned pieces are not ready", () => {
  it("puts the customer's reasons on the rows into rework and rejected, not on ready ones", () => {
    const r = at(web([L("s1", 2), L("s1", 1, "too-small")], order({ lines: [line("s1", 3)] })).ret, "received");
    const x = ok(inspect(r, [{ skuId: "s1", ready: 1, rework: 1, rejected: 1 }], ctx));
    const why = "Customer return: Defect, Too small";
    expect(x.movements.filter((m) => m.qty > 0).map((m) => [m.state, m.reason])).toEqual([["ready", undefined], ["rework", why], ["rejected", why]]);
  });
});

describe("lost parcel", () => {
  it("starts inspected with the pieces claimed, and cannot be received or returned again", () => {
    const r = ok(startLost(order(), { id: "r1", lines: [L("s1", 3, "other")] }));
    expect(r.ret).toMatchObject({ type: "lost", status: "inspected" });
    expect(r.orderPatch.lines.map((l) => l.returnedQty)).toEqual([3, 0]);
    expect(receive({ ...r.ret, type: "lost" }, customer, ctx).ok).toBe(false);
    expect(startLost(order({ lines: r.orderPatch.lines }), { id: "r2", lines: [L("s1", 1)] }).ok).toBe(false);
  });
});
