import { afterEach, describe, expect, it } from "vitest";
import { setPolicySource, type PolicyKey } from "./policy";
import { contractStatus } from "./procurement/contract";
import { toleranceBand } from "./procurement/supplier-invoice";
import { maxIssuable } from "./procurement/work-order";
import { RETURN_REASONS, requestReturn, type ReturnOrder } from "./sales/customer-return";
import { earn } from "./sales/loyalty";
import { markUndelivered, type Shipment } from "./sales/shipment";
import { sellable } from "./stock/ledger";

const change = (values: Partial<Record<PolicyKey, number>>) => setPolicySource(() => values);
afterEach(() => change({}));

const AT = "2026-12-11T10:00:00.000Z";

describe("a changed policy changes the result", () => {
  it("buying: invoice band, extra material and contract warning", () => {
    const po = { lines: [{ qty: 100 }] } as Parameters<typeof maxIssuable>[0];
    const need = { qtyPerUnit: 1 } as Parameters<typeof maxIssuable>[1];
    const contract = { endDate: "2027-01-10" };
    expect([toleranceBand(10_000, "INR"), toleranceBand(1_000_000, "INR"), toleranceBand(1_000_000, "USD")]).toEqual([50, 500, 6]);
    expect(maxIssuable(po, need)).toBe(105);
    expect(contractStatus(contract, "2026-12-11")).toBe("expiring");
    change({ "invoice.tolerancePct": 2, "invoice.toleranceInr": 900, "buying.overIssuePct": 10, "buying.contractExpiringDays": 10 });
    expect([toleranceBand(10_000, "INR"), toleranceBand(1_000_000, "INR"), toleranceBand(1_000_000, "USD")]).toEqual([200, 900, 6]);
    expect(maxIssuable(po, need)).toBe(110);
    expect(contractStatus(contract, "2026-12-11")).toBe("active");
  });

  it("selling: return window and its sentence, website buffer, delivery attempts and points", () => {
    const order = { id: "o1", number: "ENZ-1", lines: [{ skuId: "s1", qty: 1, unitPrice: 1000, reservedQty: 0, shippedQty: 1, cancelledQty: 0, returnedQty: 0 }], payment: {} } as unknown as ReturnOrder;
    const ask = () => requestReturn(order, { id: "r", lines: [{ skuId: "s1", qty: 1, reason: RETURN_REASONS[0] }], deliveredOn: "2026-11-23" }, { at: AT, today: "2026-12-11", by: "Neha" });
    const stock = [{ skuId: "s1", locationId: "wh", state: "ready" as const, ownerId: "co", qty: 10 }];
    const shipment = { id: "sh", status: "out-for-delivery", attempts: [], history: [] } as unknown as Shipment;
    const fail = () => markUndelivered(shipment, "Not at home", { at: AT, by: "Neha" });
    expect(ask()).toMatchObject({ ok: false, error: "Returns are accepted for 15 days after delivery." });
    expect(sellable(stock, "s1", "wh", { channel: "online" })).toBe(8);
    expect(fail()).toMatchObject({ patch: { status: "undelivered" } });
    expect(earn("c1", 1000, "member", "o1", AT)?.points).toBe(10);
    change({ "selling.returnWindowDays": 20, "selling.onlineBuffer": 4, "selling.deliveryAttempts": 1, "selling.rupeesPerPoint": 50 });
    expect(ask().ok).toBe(true);
    expect(sellable(stock, "s1", "wh", { channel: "online" })).toBe(6);
    expect(fail()).toMatchObject({ patch: { status: "rto-in-transit" } });
    expect(earn("c1", 1000, "member", "o1", AT)?.points).toBe(20);
    change({ "selling.returnWindowDays": 10 });
    expect(ask()).toMatchObject({ ok: false, error: "Returns are accepted for 10 days after delivery." });
  });
});
