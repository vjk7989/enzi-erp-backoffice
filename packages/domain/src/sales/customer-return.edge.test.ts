// S3.3.1 edge: customer returns domain (plan Phase 3 Wave 3, ADR-032 + addenda, ADR-034 d2 + d5).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { balances, MovementSchema, saleOut, validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import type { Customer } from "./customer";
import {
  approve,
  CustomerReturnSchema,
  decline,
  inspect,
  InspectionSchema,
  markInTransit,
  planExchange,
  receive,
  refund,
  requestReturn,
  RETURN_REASON_LABELS,
  RETURN_REASONS,
  RETURN_STATUSES,
  ReturnLineSchema,
  startLost,
  startRto,
  startStoreReturn,
  type CustomerReturn,
  type ReturnLine,
  type ReturnOrder,
  type ReturnType,
} from "./customer-return";
import type { PointEntry } from "./loyalty";
import { OrderLineSchema, WEB_LOCATION_ID, WEB_OWNER_ID, type OrderLine } from "./order";
import type { CreditEntry } from "./store-credit";

const AT = "2026-12-11T10:00:00.000Z";
const ctx = { at: AT, today: "2026-12-11", by: "Neha" };
const customer = {
  id: "c1",
  phone: "+919820012345",
  addresses: [],
  member: { joinedAt: "2026-01-01", via: "online", otpVerifiedAt: "2026-01-01", tier: "member", consent: { whatsapp: true, email: false }, preferredChannel: "whatsapp" },
} as unknown as Customer;
const line = (skuId: string, qty: number, over: Partial<OrderLine> = {}): OrderLine => ({
  skuId,
  qty,
  unitPrice: 1000,
  reservedQty: 0,
  shippedQty: qty,
  cancelledQty: 0,
  returnedQty: 0,
  ...over,
});
const pay = (amount: number, storeCredit = 0, points = 0) => ({ method: "upi" as const, gatewayRef: "DEMO-PAY-1", paidAt: AT, amount, storeCredit, points });
const order = (over: Partial<ReturnOrder> = {}): ReturnOrder => ({
  id: "o1",
  number: "ENZ-100245",
  customerId: "c1",
  lines: [line("s1", 3), line("s2", 1)],
  payment: pay(4000),
  ...over,
});
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error((r as unknown as { error: string }).error);
  return r as Extract<T, { ok: true }>;
};
const err = (r: { ok: boolean }) => {
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: string }).error;
};
const L = (skuId: string, qty: number, reason: ReturnLine["reason"] = "defect"): ReturnLine => ({ skuId, qty, reason });
const req = (o: ReturnOrder, lines: ReturnLine[], deliveredOn = "2026-12-05", c = ctx, id = "r1") => requestReturn(o, { id, lines, deliveredOn }, c);
const at = (r: CustomerReturn, status: CustomerReturn["status"], over: Partial<CustomerReturn> = {}): CustomerReturn => ({ ...r, status, ...over });
const sku = () => ({ hsn: "6109", description: "Pace Tee" });
const refundArgs = (earlier: CustomerReturn[] = [], points: PointEntry[] = []) => ({ earlier, points, customer, sku });
let seq = 0;
const stamp = (ms: readonly NewMovement[]): Movement[] => ms.map((m) => ({ ...m, id: `mv-edge-${++seq}`, createdAt: AT, updatedAt: AT }));
const withTimes = (r: CustomerReturn) => ({ ...r, createdAt: AT, updatedAt: AT });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe("edge: the 15-day window", () => {
  it("day 0, day 15 accepted; day 16 refused", () => {
    expect(req(order(), [L("s1", 1)], ctx.today).ok).toBe(true);
    expect(req(order(), [L("s1", 1)], addDays(ctx.today, -15)).ok).toBe(true);
    expect(err(req(order(), [L("s1", 1)], addDays(ctx.today, -15 - 1)))).toMatch(/15 days/);
  });

  it("across a year end: 17 Dec -> 1 Jan is 15 days (ok), 16 Dec -> 1 Jan is 16 (refused)", () => {
    const c = { ...ctx, today: "2027-01-01" };
    expect(req(order(), [L("s1", 1)], "2026-12-17", c).ok).toBe(true);
    expect(err(req(order(), [L("s1", 1)], "2026-12-16", c))).toMatch(/15 days/);
  });

  it("across a month end incl. a leap February", () => {
    expect(req(order(), [L("s1", 1)], "2028-02-14", { ...ctx, today: "2028-02-29" }).ok).toBe(true);
    expect(req(order(), [L("s1", 1)], "2028-02-14", { ...ctx, today: "2028-03-01" }).ok).toBe(false);
    expect(req(order(), [L("s1", 1)], "2026-11-15", { ...ctx, today: "2026-11-30" }).ok).toBe(true);
    expect(req(order(), [L("s1", 1)], "2026-11-15", { ...ctx, today: "2026-12-01" }).ok).toBe(false);
  });

  it("a delivery date that is not a date is not inside the window", () => {
    expect(req(order(), [L("s1", 1)], "").ok).toBe(false);
    expect(req(order(), [L("s1", 1)], "not-a-date").ok).toBe(false);
  });

  it("the window is checked before the lines (an old delivery with a bad line names the window)", () => {
    expect(err(req(order(), [L("zz", 1)], "2026-01-01"))).toMatch(/15 days/);
  });

  it("RTO has no window at all", () => {
    expect(startRto(order(), { id: "r", lines: [L("s1", 3, "other")] }).ok).toBe(true);
  });
});

describe("edge: returnable qty and claims", () => {
  it("exactly the returnable qty is accepted; one more is refused", () => {
    expect(ok(req(order(), [L("s1", 3)])).orderPatch.lines[0].returnedQty).toBe(3);
    expect(err(req(order(), [L("s1", 4)]))).toMatch(/Only 3 pieces of s1/);
  });

  it("an unshipped line (shippedQty 0) cannot be returned; a partly shipped line only up to shipped", () => {
    const o = order({ lines: [line("s1", 3, { shippedQty: 0, reservedQty: 3 }), line("s2", 3, { shippedQty: 1, reservedQty: 2 })] });
    expect(err(req(o, [L("s1", 1)]))).toMatch(/Only 0/);
    expect(err(req(o, [L("s2", 2)]))).toMatch(/Only 1/);
    expect(req(o, [L("s2", 1)]).ok).toBe(true);
    expect(err(startRto(o, { id: "r", lines: [L("s1", 1, "other")] }))).toMatch(/Only 0/);
    expect(err(startStoreReturn(o, { id: "r", lines: [L("s1", 1)], storeId: "loc-store-bandra" }, customer, ctx))).toMatch(/Only 0/);
  });

  it("two concurrent requests: the second, against the patched order, cannot over-claim", () => {
    const o = order();
    const a = ok(req(o, [L("s1", 2)], undefined, undefined, "rA"));
    const o2 = { ...o, lines: a.orderPatch.lines };
    expect(err(req(o2, [L("s1", 2)], undefined, undefined, "rB"))).toMatch(/Only 1/);
    const b = ok(req(o2, [L("s1", 1)], undefined, undefined, "rB"));
    expect(b.orderPatch.lines[0].returnedQty).toBe(3);
    expect(err(req({ ...o, lines: b.orderPatch.lines }, [L("s1", 1)]))).toMatch(/Only 0/);
  });

  it("a decline frees the claim so a new request can take it", () => {
    const o = order();
    const a = ok(req(o, [L("s1", 3)]));
    const o2 = { ...o, lines: a.orderPatch.lines };
    expect(req(o2, [L("s1", 1)]).ok).toBe(false);
    const d = ok(decline(o2, a.ret, "Tags removed"));
    expect(d.orderPatch.lines.map((l) => l.returnedQty)).toEqual([0, 0]);
    expect(ok(req({ ...o, lines: d.orderPatch.lines }, [L("s1", 3)], undefined, undefined, "r2")).ret.status).toBe("requested");
  });

  it("decline frees only this return's pieces, not another open request's", () => {
    const o = order();
    const a = ok(req(o, [L("s1", 1)], undefined, undefined, "rA"));
    const b = ok(req({ ...o, lines: a.orderPatch.lines }, [L("s1", 2), L("s2", 1)], undefined, undefined, "rB"));
    const d = ok(decline({ lines: b.orderPatch.lines }, a.ret, "no"));
    expect(d.orderPatch.lines.map((l) => l.returnedQty)).toEqual([2, 1]);
  });

  it("decline never leaves a negative returnedQty (order lines stay valid)", () => {
    const w = ok(req(order(), [L("s1", 2)]));
    const d = decline(order(), w.ret, "stale order");
    if (d.ok) for (const l of d.orderPatch.lines) expect(OrderLineSchema.safeParse(l).success).toBe(true);
  });

  it("the same SKU on two return lines with different reasons is claimed as one sum", () => {
    const r = ok(req(order(), [L("s1", 1, "too-small"), L("s1", 2, "too-large")]));
    expect(r.orderPatch.lines[0].returnedQty).toBe(3);
    expect(r.ret.lines.map((l) => l.reason)).toEqual(["too-small", "too-large"]);
  });

  it("refuses unknown SKU, fractional, negative, NaN qty and a reason not in the list", () => {
    expect(err(req(order(), [L("nope", 1)]))).toMatch(/not on the order/);
    expect(err(req(order(), [L("s1", 0.5)]))).toMatch(/whole/);
    expect(err(req(order(), [L("s1", -1)]))).toMatch(/whole/);
    expect(err(req(order(), [L("s1", Number.NaN)]))).toMatch(/whole/);
    expect(err(req(order(), [{ skuId: "s1", qty: 1, reason: "Defect" as never }]))).toMatch(/reason/);
    expect(err(req(order(), [{ skuId: "s1", qty: 1, reason: "" as never }]))).toMatch(/reason/);
    expect(err(req(order(), []))).toMatch(/Choose/);
  });

  it("one bad line refuses the whole request (nothing claimed)", () => {
    expect(req(order(), [L("s1", 1), L("s2", 2)]).ok).toBe(false);
  });
});

describe("edge: every transition from every status", () => {
  const TYPES: ReturnType[] = ["web", "rto", "store"];
  const base = (type: ReturnType): CustomerReturn => ({
    id: "r1",
    orderId: "o1",
    orderNumber: "ENZ-100245",
    customerId: "c1",
    type,
    status: "requested",
    lines: [L("s1", 1)],
    locationId: type === "store" ? "loc-store-bandra" : WEB_LOCATION_ID,
  });
  const credit: CreditEntry[] = [{ at: "2026-12-11", customerId: "c1", kind: "issue", amount: 5000, ref: "x" }];
  const steps: Record<string, (r: CustomerReturn) => { ok: boolean }> = {
    approve: (r) => approve(r),
    decline: (r) => decline({ lines: [line("s1", 3, { returnedQty: 1 })] }, r, "why"),
    markInTransit: (r) => markInTransit(r),
    receive: (r) => receive(r, customer, ctx),
    inspect: (r) => inspect(r, [{ skuId: "s1", ready: 1, rework: 0, rejected: 0 }], ctx),
    refund: (r) => refund(order(), r, refundArgs(), ctx),
    planExchange: (r) => planExchange(r, credit, { items: [{ skuId: "s9", qty: 1, unitPrice: 100 }] }),
  };
  const allowed = (step: string, type: ReturnType, status: string): boolean => {
    switch (step) {
      case "approve":
      case "decline":
        return type === "web" && status === "requested";
      case "markInTransit":
        return type === "web" && status === "approved";
      case "receive":
        return type !== "store" && status === "in-transit";
      case "inspect":
        return status === "received";
      case "refund":
        return status === "inspected";
      default:
        return status === "refunded";
    }
  };
  for (const step of Object.keys(steps))
    it(`${step}: allowed only from its one status`, () => {
      for (const type of TYPES)
        for (const status of RETURN_STATUSES) {
          if (step === "markInTransit" && type !== "web") continue; // rto/store never sit in approved
          const r = steps[step](at(base(type), status));
          expect({ type, status, ok: r.ok }).toEqual({ type, status, ok: allowed(step, type, status) });
        }
    });

  it("receive twice is refused (the second call sees received)", () => {
    const r = at(base("web"), "in-transit");
    const first = ok(receive(r, customer, ctx));
    expect(err(receive({ ...r, ...first.patch }, customer, ctx))).toMatch(/in-transit/);
  });

  it("refund before inspection is refused for a received return of every type", () => {
    for (const type of TYPES) expect(err(refund(order(), at(base(type), "received"), refundArgs(), ctx))).toMatch(/inspected/);
  });

  it("decline with an empty or whitespace reason is refused even when the status is right", () => {
    for (const why of ["", " ", "\n\t"]) expect(err(decline(order(), base("web"), why))).toMatch(/why/);
  });
});

describe("edge: receive and store returns", () => {
  it("web and RTO arrive at Bhiwandi even when the order is a store's sale", () => {
    const rto = ok(startRto(order(), { id: "rt", lines: [L("s1", 1, "other")] })).ret;
    expect(rto.locationId).toBe(WEB_LOCATION_ID);
    expect(ok(receive(rto, customer, ctx)).movements[0]).toMatchObject({ locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, state: "awaiting-inspection" });
  });

  it("an empty bin id is treated as no bin", () => {
    const x = ok(receive(at(ok(req(order(), [L("s1", 1)])).ret, "in-transit"), customer, ctx, ""));
    expect(x.movements[0].binId).toBeUndefined();
    expect(x.patch).toEqual({ status: "received" });
  });

  it("one sale-return movement per return line, all with this return as ref", () => {
    const r = at(ok(req(order(), [L("s1", 1, "too-small"), L("s1", 1, "too-large"), L("s2", 1)])).ret, "in-transit");
    const x = ok(receive(r, customer, ctx));
    expect(x.movements.map((m) => [m.skuId, m.qty, m.kind, m.refType, m.refId])).toEqual([
      ["s1", 1, "sale-return", "customer-return", "r1"],
      ["s1", 1, "sale-return", "customer-return", "r1"],
      ["s2", 1, "sale-return", "customer-return", "r1"],
    ]);
    expect(x.messages.map((m) => m.event)).toEqual(["return-received"]);
  });

  it("a store return at the store's own place, without a returns bin", () => {
    const x = ok(startStoreReturn(order(), { id: "st", lines: [L("s2", 1)], storeId: "loc-store-khan-market" }, customer, ctx));
    expect(x.ret).toMatchObject({ type: "store", status: "received", locationId: "loc-store-khan-market" });
    expect("binId" in x.ret).toBe(false);
    expect(x.movements).toHaveLength(1);
    expect(x.movements[0]).toMatchObject({ locationId: "loc-store-khan-market", state: "awaiting-inspection", ownerId: WEB_OWNER_ID, kind: "sale-return" });
    expect(x.movements[0].binId).toBeUndefined();
    expect(x.messages.map((m) => m.event)).toEqual(["return-received"]);
    expect(validateMovementBatch([], x.movements)).toEqual([]);
  });

  it("a store return with a returns bin is inspected out of that bin at the store", () => {
    const x = ok(startStoreReturn(order(), { id: "st", lines: [L("s1", 2)], storeId: "loc-store-bandra", returnsBinId: "RZ-1" }, customer, ctx));
    const ledger = stamp(x.movements);
    const i = ok(inspect(x.ret, [{ skuId: "s1", ready: 1, rework: 1, rejected: 0 }], ctx));
    expect(i.movements.every((m) => m.locationId === "loc-store-bandra" && m.binId === "RZ-1")).toBe(true);
    expect(validateMovementBatch(ledger, i.movements)).toEqual([]);
  });

  it("no refund message is sent on arrival or inspection", () => {
    const r = at(ok(req(order(), [L("s1", 1)])).ret, "in-transit");
    expect(ok(receive(r, customer, ctx)).messages.some((m) => m.event === "refund-issued")).toBe(false);
    const st = ok(startStoreReturn(order(), { id: "st", lines: [L("s1", 1)], storeId: "loc-store-bandra" }, customer, ctx));
    expect(st.messages.some((m) => m.event === "refund-issued")).toBe(false);
    expect("messages" in ok(inspect(at(r, "received"), [{ skuId: "s1", ready: 1, rework: 0, rejected: 0 }], ctx))).toBe(false);
  });
});

describe("edge: inspect totals", () => {
  const received = (lines = [L("s1", 3)]) => at(ok(req(order(), lines)).ret, "received");
  const arrived = (r: CustomerReturn) => stamp(ok(receive(at(r, "in-transit"), customer, ctx, r.binId)).movements);
  const sum = (ledger: Movement[], skuId: string, state: string) =>
    balances(ledger, { skuId, state: state as never }).reduce((s, b) => s + b.qty, 0);

  it("one over and one under the received total are both refused", () => {
    expect(err(inspect(received(), [{ skuId: "s1", ready: 2, rework: 0, rejected: 0 }], ctx))).toMatch(/all 3/);
    expect(err(inspect(received(), [{ skuId: "s1", ready: 2, rework: 1, rejected: 1 }], ctx))).toMatch(/all 3/);
  });

  it("all zero for a received SKU is refused", () => {
    expect(err(inspect(received(), [{ skuId: "s1", ready: 0, rework: 0, rejected: 0 }], ctx))).toMatch(/all 3/);
  });

  it("no results at all is refused", () => {
    expect(err(inspect(received(), [], ctx))).toMatch(/s1 too/);
  });

  it("all rejected: one pair to rejected, nothing ready", () => {
    const r = received();
    const x = ok(inspect(r, [{ skuId: "s1", ready: 0, rework: 0, rejected: 3 }], ctx));
    expect(x.movements.map((m) => [m.state, m.qty])).toEqual([["awaiting-inspection", -3], ["rejected", 3]]);
    const ledger = [...arrived(r), ...stamp(x.movements)];
    expect(sum(ledger, "s1", "ready")).toBe(0);
    expect(sum(ledger, "s1", "rejected")).toBe(3);
    expect(sum(ledger, "s1", "awaiting-inspection")).toBe(0);
  });

  it("all rework: one pair to rework", () => {
    const x = ok(inspect(received(), [{ skuId: "s1", ready: 0, rework: 3, rejected: 0 }], ctx));
    expect(x.movements.map((m) => [m.state, m.qty])).toEqual([["awaiting-inspection", -3], ["rework", 3]]);
    expect(x.movements.every((m) => m.kind === "state-change" && m.refType === "customer-return" && m.ownerId === WEB_OWNER_ID)).toBe(true);
  });

  it("a SKU split over two return lines is inspected as their sum", () => {
    expect(inspect(received([L("s1", 1, "too-small"), L("s1", 2, "defect")]), [{ skuId: "s1", ready: 3, rework: 0, rejected: 0 }], ctx).ok).toBe(true);
  });

  it("E38.11: each SKU's rework and rejected rows carry its own reasons, once each, in line order; ready rows none; the quantities stay", () => {
    const r = received([L("s1", 1, "too-small"), L("s2", 1, "changed-mind"), L("s1", 1, "defect"), L("s1", 1, "too-small")]);
    const x = ok(inspect(r, [{ skuId: "s2", ready: 0, rework: 0, rejected: 1 }, { skuId: "s1", ready: 1, rework: 1, rejected: 1 }], ctx));
    const [mind, both] = ["Customer return: Changed my mind", "Customer return: Too small, Defect"];
    expect(x.movements.map((m) => [m.skuId, m.state, m.qty, m.reason])).toEqual([
      ["s2", "awaiting-inspection", -1, mind],
      ["s2", "rejected", 1, mind],
      ["s1", "awaiting-inspection", -1, undefined],
      ["s1", "ready", 1, undefined],
      ["s1", "awaiting-inspection", -1, both],
      ["s1", "rework", 1, both],
      ["s1", "awaiting-inspection", -1, both],
      ["s1", "rejected", 1, both],
    ]);
    for (const m of x.movements.filter((y) => y.state === "ready")) expect(m).not.toHaveProperty("reason");
    for (const m of stamp(x.movements)) expect(MovementSchema.safeParse(m).success).toBe(true);
    expect(validateMovementBatch(arrived(r), x.movements)).toEqual([]);
  });

  it("E38.11: every reason a customer can give reads as its label, for web, courier and store returns", () => {
    for (const type of ["web", "rto", "store"] as const)
      for (const reason of RETURN_REASONS) {
        const x = ok(inspect({ ...received([L("s1", 1, reason)]), type }, [{ skuId: "s1", ready: 0, rework: 0, rejected: 1 }], ctx));
        expect(x.movements.map((m) => m.reason)).toEqual(Array(2).fill(`Customer return: ${RETURN_REASON_LABELS[reason]}`));
      }
  });

  it("inspecting without the arrival in the ledger is caught by the guard", () => {
    const x = ok(inspect(received(), [{ skuId: "s1", ready: 3, rework: 0, rejected: 0 }], ctx));
    expect(validateMovementBatch([], x.movements).length).toBeGreaterThan(0);
  });

  it("the inspection patch keeps the results and parses", () => {
    const r = received();
    const res = [{ skuId: "s1", ready: 1, rework: 1, rejected: 1 }];
    const x = ok(inspect(r, res, ctx));
    expect(x.patch.inspection).toEqual(res);
    expect(x.patch.inspection).not.toBe(res);
    expect(CustomerReturnSchema.safeParse(withTimes({ ...r, ...x.patch })).success).toBe(true);
  });
});

describe("edge: refund amounts", () => {
  const flow = (o: ReturnOrder, lines: ReturnLine[], id: string) => at(ok(req(o, lines, undefined, undefined, id)).ret, "inspected");

  it("paid partly with store credit and points: credit = (cash + credit) share, points restored", () => {
    // order value 2999 = 1999 UPI + 500 store credit + 500 points
    const o = order({ lines: [line("s1", 1, { unitPrice: 2999 })], payment: pay(1999, 500, 500) });
    const points: PointEntry[] = [
      { at: "2026-11-27", customerId: "c1", kind: "earn", points: 20, ref: o.number },
      { at: "2026-11-27", customerId: "c1", kind: "redeem", points: 500, ref: o.number },
    ];
    const x = ok(refund(o, flow(o, [L("s1", 1)], "r1"), refundArgs([], points), ctx));
    expect(x.amount).toBe(2499);
    expect(x.creditEntry).toMatchObject({ kind: "issue", amount: 2499, customerId: "c1", ref: "r1" });
    expect(x.pointEntries.map((e) => [e.kind, e.points])).toEqual([["reverse", 20], ["restore", 500]]);
    expect(x.patch.refund).toEqual({ value: 2999, amount: 2499 });
  });

  it("two partial returns sum exactly to the paid value with paise", () => {
    // 3001 value, 1000.01 paid in cash + 2000 points
    const o = order({ lines: [line("s1", 1, { unitPrice: 999 }), line("s2", 2, { unitPrice: 1001 })], payment: pay(1000.01, 0, 2000) });
    const a = flow(o, [L("s1", 1)], "rA");
    const xa = ok(refund(o, a, refundArgs(), ctx));
    const done = { ...a, ...xa.patch };
    const b = flow(o, [L("s2", 2)], "rB");
    const xb = ok(refund(o, b, refundArgs([done]), ctx));
    expect(Math.round((xa.amount + xb.amount) * 100) / 100).toBe(1000.01);
    expect([xa.amount, xb.amount].every((n) => Math.round(n * 100) / 100 === n)).toBe(true);
  });

  it("three one-third returns of 1000 paid add to exactly 1000 (333.33 / 333.34 / 333.33)", () => {
    const o = order({ lines: [line("s1", 3)], payment: pay(1000, 0, 2000) });
    let earlier: CustomerReturn[] = [];
    const amounts: number[] = [];
    for (const id of ["a", "b", "c"]) {
      const r = flow(o, [L("s1", 1)], id);
      const x = ok(refund(o, r, refundArgs(earlier), ctx));
      amounts.push(x.amount);
      earlier = [...earlier, { ...r, ...x.patch }];
    }
    expect(amounts).toEqual([333.33, 333.34, 333.33]);
  });

  it("a full return after a partial refunds the rest, never more than paid", () => {
    const o = order({ payment: pay(2500, 1500) }); // value 4000, paid 4000 (cash + credit)
    const a = flow(o, [L("s1", 1)], "rA");
    const xa = ok(refund(o, a, refundArgs(), ctx));
    const xb = ok(refund(o, flow(o, [L("s1", 2), L("s2", 1)], "rB"), refundArgs([{ ...a, ...xa.patch }]), ctx));
    expect(xa.amount).toBe(1000);
    expect(xb.amount).toBe(3000);
  });

  it("earlier returns that are not refunded, of another order, or this same return do not count", () => {
    const o = order();
    const r = flow(o, [L("s1", 1)], "rX");
    const noise: CustomerReturn[] = [
      { ...r, id: "q1", status: "inspected", refund: { value: 1000, amount: 1000 } },
      { ...r, id: "q2", orderId: "other", status: "refunded", refund: { value: 1000, amount: 1000 } },
      { ...r, status: "refunded", refund: { value: 1000, amount: 1000 } },
    ];
    expect(ok(refund(o, r, refundArgs(noise), ctx)).amount).toBe(1000);
  });

  it("a points-only order: no credit entry, no message, points restored", () => {
    const o = order({ payment: pay(0, 0, 4000) });
    const x = ok(refund(o, flow(o, [L("s1", 1)], "r1"), refundArgs([], [{ at: "2026-12-01", customerId: "c1", kind: "redeem", points: 4000, ref: o.number }]), ctx));
    expect(x.amount).toBe(0);
    expect(x.creditEntry).toBeNull();
    expect(x.messages).toEqual([]);
    expect(x.pointEntries).toEqual([{ at: "2026-12-11", customerId: "c1", kind: "restore", points: 1000, ref: o.number }]);
    expect(x.creditNoteLines).toHaveLength(1);
  });

  it("a zero-value line: credit note line at 0, no credit, still refunded and valid", () => {
    const o = order({ lines: [line("s1", 1), line("gift", 1, { unitPrice: 0 })], payment: pay(1000) });
    const r = flow(o, [L("gift", 1)], "r1");
    const x = ok(refund(o, r, refundArgs(), ctx));
    expect(x.amount).toBe(0);
    expect(x.creditEntry).toBeNull();
    expect(x.messages).toEqual([]);
    expect(x.creditNoteLines).toEqual([{ skuId: "gift", hsn: "6109", description: "Pace Tee", qty: 1, unitPrice: 0 }]);
    expect(CustomerReturnSchema.safeParse(withTimes({ ...r, ...x.patch })).success).toBe(true);
  });

  it("an order whose every line is free refunds 0, not NaN", () => {
    const o = order({ lines: [line("s1", 1, { unitPrice: 0 })], payment: pay(0) });
    const r = flow(o, [L("s1", 1)], "r1");
    const x = ok(refund(o, r, refundArgs(), ctx));
    expect(x.amount).toBe(0);
    expect(x.patch.refund).toEqual({ value: 0, amount: 0 });
    expect(CustomerReturnSchema.safeParse(withTimes({ ...r, ...x.patch })).success).toBe(true);
  });

  it("the refund-issued message carries the amount and goes to the customer", () => {
    const o = order();
    const x = ok(refund(o, flow(o, [L("s2", 1)], "r1"), refundArgs(), ctx));
    expect(x.messages).toHaveLength(1);
    expect(x.messages[0]).toMatchObject({ event: "refund-issued", customerId: "c1", refType: "customer-return", refId: "r1" });
    expect(x.messages[0].text).toContain("1,000");
  });

  it("the credit entry is dated today and refers to the return (the credit note)", () => {
    const o = order();
    const x = ok(refund(o, flow(o, [L("s2", 1)], "r7"), refundArgs(), { ...ctx, today: "2026-12-31" }));
    expect(x.creditEntry).toEqual({ at: "2026-12-31", customerId: "c1", kind: "issue", amount: 1000, ref: "r7" });
  });
});

describe("edge: RTO full flow", () => {
  it("in-transit -> received -> inspected -> refunded -> exchange, whole paid value back", () => {
    const o = order({ payment: pay(3000, 0, 1000) });
    let r = ok(startRto(o, { id: "rto1", lines: [L("s1", 3, "other"), L("s2", 1, "other")] })).ret;
    expect(r).toMatchObject({ type: "rto", status: "in-transit", locationId: WEB_LOCATION_ID });
    const rec = ok(receive(r, customer, ctx, "RET-01"));
    const ledger = stamp(rec.movements);
    r = { ...r, ...rec.patch };
    const ins = ok(inspect(r, [{ skuId: "s1", ready: 2, rework: 0, rejected: 1 }, { skuId: "s2", ready: 1, rework: 0, rejected: 0 }], ctx));
    expect(validateMovementBatch(ledger, ins.movements)).toEqual([]);
    r = { ...r, ...ins.patch };
    const points: PointEntry[] = [{ at: "2026-12-01", customerId: "c1", kind: "redeem", points: 1000, ref: o.number }];
    const ref = ok(refund(o, r, refundArgs([], points), ctx));
    expect(ref.amount).toBe(3000);
    expect(ref.pointEntries.map((e) => [e.kind, e.points])).toEqual([["restore", 1000]]);
    r = { ...r, ...ref.patch };
    expect(CustomerReturnSchema.safeParse(withTimes(r)).success).toBe(true);
    const ex = ok(planExchange(r, [ref.creditEntry!], { items: [{ skuId: "s9", qty: 1, unitPrice: 2000 }] }));
    expect(ex.draft).toMatchObject({ total: 2000, storeCredit: 2000, payNow: null, exchangeOfReturnId: "rto1" });
  });
});

describe("edge: exchange", () => {
  const refunded = at(ok(req(order(), [L("s1", 1)])).ret, "refunded");
  const credit = (amount: number, customerId = "c1"): CreditEntry[] => [{ at: "2026-12-11", customerId, kind: "issue", amount, ref: "r1" }];
  const item = (unitPrice: number, qty = 1) => ({ skuId: "s9", qty, unitPrice });

  it("credit covers it exactly: no payment, no method needed", () => {
    expect(ok(planExchange(refunded, credit(1000), { items: [item(1000)] })).draft).toMatchObject({ total: 1000, storeCredit: 1000, payNow: null });
  });

  it("credit exceeds the new items: spends only the total, the rest stays", () => {
    expect(ok(planExchange(refunded, credit(5000), { items: [item(999.99)] })).draft).toMatchObject({ total: 999.99, storeCredit: 999.99, payNow: null });
  });

  it("credit covers part: the rest needs a method, paise kept", () => {
    expect(err(planExchange(refunded, credit(1000), { items: [item(1000.01)] }))).toMatch(/how to pay/);
    expect(ok(planExchange(refunded, credit(1000), { items: [item(1000.01)], method: "card" })).draft.payNow).toEqual({ method: "card", amount: 0.01 });
  });

  it("no credit at all: everything paid now", () => {
    expect(ok(planExchange(refunded, [], { items: [item(500, 2)], method: "upi" })).draft).toMatchObject({ total: 1000, storeCredit: 0, payNow: { method: "upi", amount: 1000 } });
  });

  it("another customer's credit is not spent; spent credit lowers the balance", () => {
    expect(ok(planExchange(refunded, credit(5000, "c2"), { items: [item(100)], method: "upi" })).draft.storeCredit).toBe(0);
    const mixed: CreditEntry[] = [...credit(1000), { at: "2026-12-11", customerId: "c1", kind: "spend", amount: 600, ref: "o9" }];
    expect(ok(planExchange(refunded, mixed, { items: [item(1000)], method: "upi" })).draft).toMatchObject({ storeCredit: 400, payNow: { amount: 600 } });
  });

  it("refuses a negative or NaN price and a fractional qty", () => {
    expect(err(planExchange(refunded, credit(1000), { items: [item(-1)] }))).toMatch(/whole/);
    expect(err(planExchange(refunded, credit(1000), { items: [item(Number.NaN)] }))).toMatch(/whole/);
    expect(err(planExchange(refunded, credit(1000), { items: [item(100, 1.5)] }))).toMatch(/whole/);
  });

  it("the draft lines are copies", () => {
    const items = [item(100)];
    const d = ok(planExchange(refunded, credit(1000), { items })).draft;
    expect(d.lines).toEqual(items);
    expect(d.lines[0]).not.toBe(items[0]);
  });
});

describe("edge: schemas and labels", () => {
  it("labels cover exactly the reasons", () => {
    expect(Object.keys(RETURN_REASON_LABELS).sort()).toEqual([...RETURN_REASONS].sort());
  });

  it("ReturnLineSchema refuses a reason not in the list, zero and fractional qty", () => {
    expect(ReturnLineSchema.safeParse(L("s1", 1)).success).toBe(true);
    expect(ReturnLineSchema.safeParse({ skuId: "s1", qty: 1, reason: "wrong-colour" }).success).toBe(false);
    expect(ReturnLineSchema.safeParse(L("s1", 0)).success).toBe(false);
    expect(ReturnLineSchema.safeParse(L("s1", 1.5)).success).toBe(false);
    expect(ReturnLineSchema.safeParse(L("", 1)).success).toBe(false);
  });

  it("InspectionSchema: zeros allowed, negatives and fractions refused", () => {
    expect(InspectionSchema.safeParse({ skuId: "s1", ready: 0, rework: 0, rejected: 0 }).success).toBe(true);
    expect(InspectionSchema.safeParse({ skuId: "s1", ready: -1, rework: 0, rejected: 0 }).success).toBe(false);
    expect(InspectionSchema.safeParse({ skuId: "s1", ready: 0.5, rework: 0, rejected: 0 }).success).toBe(false);
  });

  it("a record needs createdAt/updatedAt and at least one line", () => {
    const r = ok(req(order(), [L("s1", 1)])).ret;
    expect(CustomerReturnSchema.safeParse(r).success).toBe(false);
    expect(CustomerReturnSchema.safeParse(withTimes(r)).success).toBe(true);
    expect(CustomerReturnSchema.safeParse(withTimes({ ...r, lines: [] })).success).toBe(false);
    expect(CustomerReturnSchema.safeParse(withTimes({ ...r, type: "pos" as never })).success).toBe(false);
  });
});

describe("edge: inputs are never mutated (deep-frozen)", () => {
  const freeze = <T>(o: T): T => {
    if (o && typeof o === "object") {
      for (const v of Object.values(o)) freeze(v);
      Object.freeze(o);
    }
    return o;
  };

  it("every function runs on frozen inputs without throwing", () => {
    const o = freeze(order({ payment: pay(3000, 0, 1000) }));
    const lines = freeze([L("s1", 2)]);
    const c = freeze({ ...ctx });
    const cust = freeze(structuredClone(customer));
    const w = ok(requestReturn(o, freeze({ id: "r1", lines, deliveredOn: "2026-12-05" }), c));
    const ret = freeze(w.ret);
    const patched = freeze({ ...o, lines: w.orderPatch.lines });
    expect(() => decline(patched, ret, "x")).not.toThrow();
    expect(() => approve(ret)).not.toThrow();
    expect(() => markInTransit(freeze(at(ret, "approved")))).not.toThrow();
    expect(() => receive(freeze(at(ret, "in-transit")), cust, c, "RET-01")).not.toThrow();
    expect(() => startRto(o, freeze({ id: "x", lines }))).not.toThrow();
    expect(() => startStoreReturn(o, freeze({ id: "x", lines, storeId: "st", returnsBinId: "b" }), cust, c)).not.toThrow();
    const results = freeze([{ skuId: "s1", ready: 1, rework: 0, rejected: 1 }]);
    expect(() => inspect(freeze(at(ret, "received", { binId: "RET-01" })), results, c)).not.toThrow();
    const points = freeze([{ at: "2026-12-01", customerId: "c1", kind: "redeem", points: 1000, ref: o.number }] as PointEntry[]);
    const earlier = freeze([at(ret, "refunded", { id: "r0", refund: { value: 1000, amount: 750 } })]);
    expect(() => refund(o, freeze(at(ret, "inspected")), freeze({ earlier, points, customer: cust, sku }), c)).not.toThrow();
    const credit = freeze([{ at: "2026-12-11", customerId: "c1", kind: "issue", amount: 100, ref: "r1" }] as CreditEntry[]);
    expect(() => planExchange(freeze(at(ret, "refunded")), credit, freeze({ items: freeze([{ skuId: "s9", qty: 1, unitPrice: 500 }]), method: "upi" }))).not.toThrow();
    expect(o.lines.map((l) => l.returnedQty)).toEqual([0, 0]);
  });

  it("returned records and patches do not share objects with the inputs", () => {
    const o = order();
    const lines = [L("s1", 1)];
    const w = ok(req(o, lines));
    expect(w.ret.lines[0]).not.toBe(lines[0]);
    expect(w.orderPatch.lines[0]).not.toBe(o.lines[0]);
    w.orderPatch.lines[0].returnedQty = 99;
    expect(o.lines[0].returnedQty).toBe(0);
  });
});

describe("edge: movements against the real seeded ledger after a seeded shipment", () => {
  const json = (p: string) => JSON.parse(readFileSync(new URL(`../../../../apps/web/src/data/seed/${p}`, import.meta.url), "utf8"));
  const T = (m: object) => ({ ...m, createdAt: AT, updatedAt: AT });
  const ledger0: Movement[] = [
    ...json("stock/movements.json"),
    ...json("stock/transfer-movements.json"),
    ...json("stock/receipt-movements.json"),
    ...json("selling/order-movements.json"),
  ].map((m) => MovementSchema.parse(T(m)));
  const orders = json("selling/orders.json") as (ReturnOrder & { payment: ReturnOrder["payment"] })[];
  const seedCustomers = json("selling/customers.json") as Customer[];
  const WEB = { locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID };
  const qty = (ledger: readonly Movement[], skuId: string, state: string) =>
    balances(ledger, { ...WEB, skuId, state: state as never }).reduce((s, b) => s + b.qty, 0);
  const negatives = (ledger: readonly Movement[]) => balances(ledger).filter((b) => b.qty < 0);

  /** Ships every reserved piece of a seeded order: `sale` out of reserved, then marks the lines shipped. */
  const ship = (id: string) => {
    const o = orders.find((x) => x.id === id)!;
    const out = o.lines
      .filter((l) => l.reservedQty > 0)
      .map((l) => saleOut({ ...WEB, skuId: l.skuId, qty: l.reservedQty, state: "reserved", at: "2026-12-01T10:00:00.000Z", by: "Warehouse", refType: "shipment", refId: `shp-${id}` }));
    expect(validateMovementBatch(ledger0, out)).toEqual([]);
    const order: ReturnOrder = {
      id: o.id,
      number: o.number,
      customerId: o.customerId,
      payment: o.payment,
      lines: o.lines.map((l) => ({ ...l, shippedQty: l.reservedQty, reservedQty: 0 })),
    };
    return { order, ledger: [...ledger0, ...stamp(out)], customer: seedCustomers.find((c) => c.id === o.customerId)! };
  };

  it("the seed ledger itself has no negative balance", () => {
    expect(negatives(ledger0)).toEqual([]);
  });

  it("web return of ord-seed-08 (UPI + store credit): every step validates, stock comes back as chosen", () => {
    const s = ship("ord-seed-08");
    const skuId = s.order.lines[0].skuId;
    const readyBefore = qty(s.ledger, skuId, "ready");
    let r = ok(requestReturn(s.order, { id: "ret-e-1", lines: [L(skuId, 1, "too-large")], deliveredOn: "2026-12-03" }, ctx)).ret;
    r = { ...r, ...ok(approve(r)).patch };
    r = { ...r, ...ok(markInTransit(r)).patch };
    const rec = ok(receive(r, s.customer, ctx, "BHW-RET-01"));
    expect(validateMovementBatch(s.ledger, rec.movements)).toEqual([]);
    let ledger = [...s.ledger, ...stamp(rec.movements)];
    expect(qty(ledger, skuId, "awaiting-inspection")).toBe(1);
    expect(rec.messages[0]).toMatchObject({ event: "return-received", customerId: "cus-022" });
    r = { ...r, ...rec.patch };
    const ins = ok(inspect(r, [{ skuId, ready: 1, rework: 0, rejected: 0 }], ctx));
    expect(validateMovementBatch(ledger, ins.movements)).toEqual([]);
    ledger = [...ledger, ...stamp(ins.movements)];
    expect(qty(ledger, skuId, "ready")).toBe(readyBefore + 1);
    expect(qty(ledger, skuId, "awaiting-inspection")).toBe(0);
    expect(negatives(ledger)).toEqual([]);
    // applying the inspection a second time would drive awaiting-inspection negative: the guard refuses it
    expect(validateMovementBatch(ledger, ins.movements).length).toBeGreaterThan(0);
    r = { ...r, ...ins.patch };
    const ref = ok(refund(s.order, r, { earlier: [], points: [], customer: s.customer, sku }, ctx));
    expect(ref.amount).toBe(2999); // 2499 UPI + 500 store credit
    expect(CustomerReturnSchema.safeParse(withTimes({ ...r, ...ref.patch })).success).toBe(true);
  });

  it("ord-seed-13 had only 1 of 3 reserved: after shipping it, only 1 can be returned", () => {
    const s = ship("ord-seed-13");
    const skuId = s.order.lines[0].skuId;
    expect(err(requestReturn(s.order, { id: "x", lines: [L(skuId, 2)], deliveredOn: "2026-12-05" }, ctx))).toMatch(/Only 1/);
    expect(requestReturn(s.order, { id: "x", lines: [L(skuId, 1)], deliveredOn: "2026-12-05" }, ctx).ok).toBe(true);
  });

  it("an unreserved seeded order (ord-seed-05) has nothing shipped and nothing returnable", () => {
    const s = ship("ord-seed-05");
    expect(err(startRto(s.order, { id: "x", lines: [L(s.order.lines[0].skuId, 1, "other")] }))).toMatch(/Only 0/);
  });

  it("RTO of ord-seed-01 (two SKUs) through receive + inspect validates and never goes negative", () => {
    const s = ship("ord-seed-01");
    const lines = s.order.lines.map((l) => L(l.skuId, l.shippedQty, "other"));
    let r = ok(startRto(s.order, { id: "rto-e-1", lines })).ret;
    const rec = ok(receive(r, s.customer, ctx));
    expect(validateMovementBatch(s.ledger, rec.movements)).toEqual([]);
    let ledger = [...s.ledger, ...stamp(rec.movements)];
    r = { ...r, ...rec.patch };
    const ins = ok(inspect(r, s.order.lines.map((l, k) => ({ skuId: l.skuId, ready: 0, rework: k === 0 ? 1 : 0, rejected: k === 0 ? 0 : 1 })), ctx));
    expect(validateMovementBatch(ledger, ins.movements)).toEqual([]);
    ledger = [...ledger, ...stamp(ins.movements)];
    expect(negatives(ledger)).toEqual([]);
    expect(qty(ledger, s.order.lines[0].skuId, "rework")).toBe(1);
    expect(qty(ledger, s.order.lines[1].skuId, "rejected")).toBe(1);
    const ref = ok(refund(s.order, { ...r, ...ins.patch }, { earlier: [], points: [], customer: s.customer, sku }, ctx));
    expect(ref.amount).toBe(5098);
  });

  it("a store return lands at the store, not at Bhiwandi, and leaves Bhiwandi untouched", () => {
    const s = ship("ord-seed-02");
    const skuId = s.order.lines[0].skuId;
    const before = qty(s.ledger, skuId, "awaiting-inspection");
    const x = ok(startStoreReturn(s.order, { id: "st-e-1", lines: [L(skuId, 2)], storeId: "loc-store-bandra" }, s.customer, ctx));
    expect(validateMovementBatch(s.ledger, x.movements)).toEqual([]);
    const ledger = [...s.ledger, ...stamp(x.movements)];
    expect(qty(ledger, skuId, "awaiting-inspection")).toBe(before);
    expect(balances(ledger, { skuId, locationId: "loc-store-bandra", state: "awaiting-inspection" }).reduce((t, b) => t + b.qty, 0)).toBeGreaterThanOrEqual(2);
  });
});

// E33.9: the refund behind a lost parcel (R16, R18, money example B in section 4 of docs/bmad/epics/e33-incoming-shipments.md).
describe("edge: a lost parcel is refunded like an RTO, without stock", () => {
  const lose = (o: ReturnOrder, lines: ReturnLine[], id = "lost1") => ok(startLost(o, { id, lines }));
  const rtoInspected = (o: ReturnOrder, lines: ReturnLine[], id = "lost1") => {
    const r = ok(startRto(o, { id, lines })).ret;
    const received = { ...r, ...ok(receive(r, customer, ctx)).patch };
    return { ...received, ...ok(inspect(received, lines.map((l) => ({ skuId: l.skuId, ready: l.qty, rework: 0, rejected: 0 })), ctx)).patch };
  };
  const earned = (o: ReturnOrder, earn: number, redeem: number): PointEntry[] => [
    { at: "2026-12-01", customerId: "c1", kind: "earn", points: earn, ref: o.number },
    { at: "2026-12-01", customerId: "c1", kind: "redeem", points: redeem, ref: o.number },
  ];

  it("example B: one garment of 2,100 gives 2,100 store credit and a credit note line of 2,100, with no claim or receipt first", () => {
    const o = order({ lines: [line("s1", 1, { unitPrice: 2100 })], payment: pay(2100) });
    const { ret, ...rest } = lose(o, [L("s1", 1, "other")]);
    expect(ret).toMatchObject({ type: "lost", status: "inspected", orderId: "o1", customerId: "c1" });
    expect("movements" in rest).toBe(false);
    const x = ok(refund(o, ret, refundArgs(), ctx));
    expect(x.creditEntry).toEqual({ at: "2026-12-11", customerId: "c1", kind: "issue", amount: 2100, ref: "lost1" });
    expect(x.creditNoteLines).toEqual([{ skuId: "s1", hsn: "6109", description: "Pace Tee", qty: 1, unitPrice: 2100 }]);
    expect("movements" in x).toBe(false);
    expect(CustomerReturnSchema.safeParse(withTimes({ ...ret, ...x.patch })).success).toBe(true);
  });

  it("two parcels lost one after the other: cash, store credit and points come back to the paisa", () => {
    // Value 999 + 2 x 1001 = 3001, paid 1000.25 cash + 500.75 credit + 1500 points: 1501.00 to give back.
    // First 1501 x 999 / 3001 = 499.67, then the rest 1001.33. Points: 3 of 10 and 499 of 1500, then 7 and 1001.
    const o = order({ lines: [line("s1", 1, { unitPrice: 999 }), line("s2", 2, { unitPrice: 1001 })], payment: pay(1000.25, 500.75, 1500) });
    const points = earned(o, 10, 1500);
    const a = lose(o, [L("s1", 1, "other")], "lostA");
    const xa = ok(refund(o, a.ret, refundArgs([], points), ctx));
    expect(xa.amount).toBe(499.67);
    expect(xa.pointEntries.map((e) => [e.kind, e.points])).toEqual([["reverse", 3], ["restore", 499]]);

    const o2 = { ...o, lines: a.orderPatch.lines };
    const b = lose(o2, [L("s2", 2, "other")], "lostB");
    const xb = ok(refund(o2, b.ret, refundArgs([{ ...a.ret, ...xa.patch }], [...points, ...xa.pointEntries]), ctx));
    expect(xb.amount).toBe(1001.33);
    expect(xb.pointEntries.map((e) => [e.kind, e.points])).toEqual([["reverse", 7], ["restore", 1001]]);
  });

  it("gives exactly what an RTO of the same lines gives", () => {
    const o = order({ payment: pay(2500.5, 499.5, 1000) });
    const lines = [L("s1", 2, "other"), L("s2", 1, "other")];
    const args = refundArgs([], earned(o, 25, 1000));
    const x = ok(refund(o, lose(o, lines).ret, args, ctx));
    expect(x.amount).toBe(2250); // 3 of 4 pieces of 3,000 paid
    expect(x).toEqual(ok(refund(o, rtoInspected(o, lines), args, ctx)));
  });

  it("the pieces cannot come back a second time in any way, before or after the refund", () => {
    const o = order();
    const a = lose(o, [L("s1", 3, "other"), L("s2", 1, "other")]);
    const o2 = { ...o, lines: a.orderPatch.lines };
    const again = [L("s1", 1, "other")];
    expect(err(startLost(o2, { id: "r2", lines: again }))).toMatch(/Only 0/);
    expect(err(startRto(o2, { id: "r2", lines: again }))).toMatch(/Only 0/);
    expect(err(req(o2, again))).toMatch(/Only 0/);
    expect(err(startStoreReturn(o2, { id: "r2", lines: again, storeId: "loc-store-bandra" }, customer, ctx))).toMatch(/Only 0/);
    const paid = { ...a.ret, ...ok(refund(o2, a.ret, refundArgs(), ctx)).patch };
    expect(refund(o2, paid, refundArgs([paid]), ctx).ok).toBe(false);
  });

  it("claims only its own pieces: the other parcel's piece can still be returned, once", () => {
    const o = order({ lines: [line("s1", 2)], payment: pay(2000) });
    const a = lose(o, [L("s1", 1, "other")]);
    const o2 = { ...o, lines: a.orderPatch.lines };
    const b = ok(req(o2, [L("s1", 1)], undefined, undefined, "r2"));
    expect(b.orderPatch.lines[0].returnedQty).toBe(2);
    expect(err(req(o2, [L("s1", 2)]))).toMatch(/Only 1/);
    expect(o.lines[0].returnedQty).toBe(0);
  });

  it("no step but the refund takes it, so no stock can move", () => {
    const { ret } = lose(order(), [L("s1", 1, "other")]);
    expect(approve(ret).ok).toBe(false);
    expect(decline(order({ lines: [line("s1", 3, { returnedQty: 1 })] }), ret, "found it").ok).toBe(false);
    expect(markInTransit(ret).ok).toBe(false);
    expect(receive(ret, customer, ctx).ok).toBe(false);
    expect(inspect(ret, [{ skuId: "s1", ready: 1, rework: 0, rejected: 0 }], ctx).ok).toBe(false);
  });

  it("refuses nothing chosen, zero, a part piece, an unknown item, too many and pieces never shipped", () => {
    const o = order({ lines: [line("s1", 3), line("s2", 1, { shippedQty: 0, reservedQty: 1 })] });
    for (const lines of [[], [L("s1", 0)], [L("s1", 0.5)], [L("zz", 1)], [L("s1", 4)], [L("s1", 2), L("s1", 2)], [L("s2", 1)]]) expect(startLost(o, { id: "x", lines }).ok, JSON.stringify(lines)).toBe(false);
  });
});
