// E36.3 edges: every business limit is read from its policy when a decision is made; what is already recorded does not move.
import { afterEach, describe, expect, it } from "vitest";
import { setPolicySource, type PolicyKey } from "./policy";
import { contractStatus } from "./procurement/contract";
import type { PoLine, PurchaseOrder } from "./procurement/purchase-order";
import { matchInvoice, runMatch, transitionInvoice, type SupplierInvoice } from "./procurement/supplier-invoice";
import { issuedQty, issueMaterials } from "./procurement/work-order";
import { requestReturn, type ReturnOrder } from "./sales/customer-return";
import { earn, forReturn } from "./sales/loyalty";
import { changeSize, orderStatus, reserve, reserveWaiting, type Order } from "./sales/order";
import { markUndelivered, type Shipment } from "./sales/shipment";
import { sellable, type Movement, type NewMovement } from "./stock/ledger";

const change = (values: Partial<Record<PolicyKey, number>>) => setPolicySource(() => values);
afterEach(() => change({}));

const AT = "2026-12-11T10:00:00.000Z";
const ctx = { at: AT, today: "2026-12-11", by: "Neha" };
const day = (n: number) => new Date(Date.parse(`${ctx.today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/* ---------------- buying ---------------- */

const finance = { user: { id: "usr-farah", name: "Farah", role: "finance" }, at: AT } as Parameters<typeof runMatch>[2];
/** 100 pieces ordered at 1,000 and received, no tax; so a rate of 1,009 bills 100,900 and differs by 900. */
const invoicePo = { lines: [{ id: "l1", materialId: "m", qty: 100, uom: "pcs", rate: 1000, taxPct: 0, receivedQty: 100, invoicedQty: 0 } as PoLine] };
const invoice = (rate: number) => ({ id: "i1", number: "INV-1", status: "draft", lines: [{ poLineId: "l1", materialId: "m", uom: "pcs", qty: 100, rate }], history: [] }) as unknown as SupplierInvoice;
const matched = (rate: number, currency = "INR") => {
  const inv = invoice(rate);
  const r = runMatch(inv, matchInvoice(invoicePo, inv), finance, { currency });
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};

describe("edge: invoice difference", () => {
  it("a rupee invoice passes up to the smaller of the changed percent and the changed amount, and not one rupee more", () => {
    change({ "invoice.tolerancePct": 2, "invoice.toleranceInr": 900 }); // the amount is the smaller one
    expect(matched(1009)).toMatchObject({ status: "matched", resolution: "Within the invoice tolerance: ₹900.00 of ₹900.00 allowed." });
    expect(matched(1009.01).status).toBe("difference");
    change({ "invoice.tolerancePct": 1, "invoice.toleranceInr": 100000 }); // the percent is the smaller one
    expect(matched(1010).status).toBe("matched"); // 1,000 of 1,010
    expect(matched(1010.11).status).toBe("difference"); // 1,011 of 1,010.11
    for (const zero of [{ "invoice.tolerancePct": 0 }, { "invoice.toleranceInr": 0 }]) {
      change(zero);
      expect(matched(1000.01).status).toBe("difference");
      expect(matched(1000).status).toBe("matched");
    }
  });

  it("other currencies follow the percent but keep their own amounts, whatever the rupee amount is", () => {
    change({ "invoice.tolerancePct": 10, "invoice.toleranceInr": 0 });
    for (const [currency, abs] of [["USD", 6], ["EUR", 5], ["SGD", 8], ["CNY", 40]] as const) {
      expect(matched(1000 + abs / 100, currency).status, currency).toBe("matched");
      expect(matched(1000 + (abs + 1) / 100, currency).status, currency).toBe("difference");
    }
    expect(matched(1000.01, "GBP").status).toBe("difference"); // no band at all
    change({ "invoice.tolerancePct": 0 });
    expect(matched(1000.01, "USD").status).toBe("difference");
  });

  it("an invoice matched and approved under a wide limit keeps its status, note and history, and can still be paid", () => {
    change({ "invoice.tolerancePct": 2, "invoice.toleranceInr": 900 });
    const inv = { ...invoice(1009), ...matched(1009) } as SupplierInvoice;
    change({ "invoice.tolerancePct": 0, "invoice.toleranceInr": 0 });
    const approved = transitionInvoice(inv, "approved", finance); // no note asked: it is recorded as matched
    if (!approved.ok) throw new Error(approved.error);
    const now = { ...inv, ...approved.patch } as SupplierInvoice;
    expect(now).toMatchObject({ status: "approved", resolution: "Within the invoice tolerance: ₹900.00 of ₹900.00 allowed." });
    expect(runMatch(now, matchInvoice(invoicePo, now), finance, { currency: "INR" })).toMatchObject({ ok: false });
    expect(transitionInvoice(now, "paid", finance)).toMatchObject({ ok: true, patch: { status: "paid" } });
  });
});

it("edge: extra material: both sides of 10% and of 0%, with the percent in force in the sentence", () => {
  const po = {
    id: "wo1", status: "sent", kind: "job-work", lines: [{ id: "l1", qty: 1000 }], history: [], components: [{ materialId: "fab", qtyPerUnit: 0.25, uom: "kg" }],
  } as unknown as PurchaseOrder; // needs 250 kg
  const issue = (qty: number, to = po) => issueMaterials(to, [{ materialId: "fab", qty }], { id: "u", name: "W", role: "warehouse" }, AT);
  change({ "buying.overIssuePct": 10 });
  const issued = issue(275);
  expect(issuedQty(issued, "fab")).toBe(275);
  expect(() => issue(275.01)).toThrow("That is more than the 10% allowed over what the work order needs");
  change({ "buying.overIssuePct": 0 });
  expect(issuedQty(issued, "fab")).toBe(275); // already handed over: stays, but no more goes out
  expect(() => issue(0.01, issued)).toThrow("more than the 0% allowed");
  expect(issuedQty(issue(250), "fab")).toBe(250);
  expect(() => issue(250.01)).toThrow("more than the 0% allowed");
});

it("edge: contract warning: both sides of the shortest and the longest period; ended and renewed do not depend on it", () => {
  const status = (left: number, renewedToId?: string) => contractStatus({ endDate: day(left), renewedToId }, ctx.today);
  change({ "buying.contractExpiringDays": 1 });
  expect([status(0), status(1), status(2)]).toEqual(["expiring", "expiring", "active"]);
  change({ "buying.contractExpiringDays": 365 });
  expect([status(365), status(366), status(-1), status(5, "next")]).toEqual(["expiring", "active", "expired", "renewed"]);
});

/* ---------------- selling ---------------- */

const bought = { id: "o1", number: "ENZ-1", lines: [{ skuId: "s1", qty: 1, unitPrice: 1000, reservedQty: 0, shippedQty: 1, cancelledQty: 0, returnedQty: 0 }], payment: {} } as unknown as ReturnOrder;
const askAfter = (days: number) => requestReturn(bought, { id: "r", lines: [{ skuId: "s1", qty: 1, reason: "defect" }], deliveredOn: day(-days) }, ctx);

it("edge: return window of 0, 1 and 20 days: the last day passes, the next is refused with the number in force", () => {
  for (const [days, words] of [[0, "0 days"], [1, "1 day"], [20, "20 days"]] as const) {
    change({ "selling.returnWindowDays": days });
    expect(askAfter(days).ok, words).toBe(true);
    expect(askAfter(days + 1), words).toEqual({ ok: false, error: `Returns are accepted for ${words} after delivery.` });
  }
});

describe("edge: delivery attempts", () => {
  const out = (failed: number) => ({ id: "sh", status: "out-for-delivery", attempts: Array.from({ length: failed }, () => ({ at: AT, reason: "Shut" })), history: [] }) as unknown as Shipment;
  const failOn = (failed: number) => {
    const r = markUndelivered(out(failed), "Not at home", ctx);
    if (!r.ok) throw new Error(r.error);
    return [r.patch.status, r.patch.attempts?.length];
  };
  it("one attempt sends the parcel back at once; a limit lowered below the attempts made sends it back on the next failure", () => {
    change({ "selling.deliveryAttempts": 1 });
    expect(failOn(0)).toEqual(["rto-in-transit", 1]);
    expect(failOn(2)).toEqual(["rto-in-transit", 3]);
  });
  it("a raised limit gives the parcel its extra attempts, but a parcel on its way back stays on its way back", () => {
    change({ "selling.deliveryAttempts": 5 });
    expect([failOn(2), failOn(3), failOn(4)]).toEqual([["undelivered", 3], ["undelivered", 4], ["rto-in-transit", 5]]);
    expect(markUndelivered({ ...out(3), status: "rto-in-transit" }, "again", ctx)).toMatchObject({ ok: false });
  });
});

describe("edge: pieces kept back from the website", () => {
  let n = 0;
  const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-${++n}`, createdAt: AT, updatedAt: AT });
  const stock = (skuId: string, qty: number) => stamp({ at: AT, skuId, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "opening", by: "sys" });
  const order = (qty: number): Pick<Order, "id" | "lines"> => ({ id: "o1", lines: [{ skuId: "s1", qty, unitPrice: 999, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 }] });
  const base = [stock("s1", 5), stock("s2", 5)];
  const sell = (channel: "online" | "store") => sellable(base, "s1", "loc-bhiwandi", { channel });
  const got = (step: ReturnType<typeof reserve>) => {
    if (!step.ok) throw new Error(step.error);
    return step;
  };

  it("0 sells the last piece; as many as the stock, or more, sells none and never goes below zero; stores do not notice", () => {
    for (const [buffer, online] of [[0, 5], [4, 1], [5, 0], [6, 0], [1000, 0]]) {
      change({ "selling.onlineBuffer": buffer });
      expect([sell("online"), sell("store")], `${buffer}`).toEqual([online, 5]);
      expect(got(reserve(order(9), base, ctx)).patch.lines[0].reservedQty, `${buffer}`).toBe(online);
    }
  });

  it("a reserved order keeps its pieces when the buffer grows past the stock; only a new decision is refused", () => {
    change({ "selling.onlineBuffer": 0 });
    const first = got(reserve(order(5), base, ctx));
    const held = { id: "o1", lines: first.patch.lines };
    const ledger = [...base, ...first.movements.map(stamp)];
    change({ "selling.onlineBuffer": 1000 });
    expect(orderStatus(held)).toBe("reserved");
    expect(got(reserveWaiting(held, ledger, ctx))).toMatchObject({ patch: { lines: held.lines }, movements: [] });
    expect(changeSize(held, 0, "s2", ledger, ctx)).toEqual({ ok: false, error: "s2 does not have 5 pieces to sell online." });
  });
});

it("edge: loyalty points: both sides of the first point, and a return takes back what was earned, not what would be earned now", () => {
  const points = (paid: number, tier: "member" | "founding" = "member") => earn("c1", paid, tier, "ENZ-1", ctx.today)?.points ?? 0;
  const old = earn("c1", 1000, "member", "ENZ-1", "2026-12-01")!;
  expect(old.points).toBe(10);
  change({ "selling.rupeesPerPoint": 50 });
  expect([points(49.99), points(50), points(99.99), points(100), points(50, "founding")]).toEqual([0, 1, 1, 2, 2]);
  change({ "selling.rupeesPerPoint": 1 });
  expect(points(1000)).toBe(1000);
  const whole = { customerId: "c1", orderRef: "ENZ-1", orderValue: 1000, returnedValue: 1000, at: ctx.today };
  expect(forReturn([old], whole)).toMatchObject([{ kind: "reverse", points: 10 }]);
});

it("edge: a stored value that is not allowed, and a value put back, both behave as today", () => {
  const today = () => [matched(1005).status, matched(1005.01).status, contractStatus({ endDate: day(60) }, ctx.today), contractStatus({ endDate: day(61) }, ctx.today), askAfter(15).ok, askAfter(16), earn("c1", 199, "member", "o", ctx.today)?.points];
  const normal = today();
  expect(normal).toEqual(["matched", "difference", "expiring", "active", true, { ok: false, error: "Returns are accepted for 15 days after delivery." }, 1]);
  change({ "invoice.tolerancePct": 0.555, "invoice.toleranceInr": -1, "buying.contractExpiringDays": 0, "selling.returnWindowDays": Number.NaN, "selling.rupeesPerPoint": 0 });
  expect(today()).toEqual(normal);
  change({ "invoice.tolerancePct": 10, "invoice.toleranceInr": 100000, "buying.contractExpiringDays": 365, "selling.returnWindowDays": 365, "selling.rupeesPerPoint": 1 });
  expect(today()).not.toEqual(normal);
  change({});
  expect(today()).toEqual(normal);
});
