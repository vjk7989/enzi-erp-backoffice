import { describe, expect, it } from "vitest";
import { businessOrderStatus, cancelRest, newBusinessOrder } from "./business-order";

const ctx = { user: { id: "usr-1", name: "Asha", role: "founder" as const, status: "active" as const }, at: "2026-12-27T10:00:00.000Z", id: "bo-1", number: "BO-000001" };
const customer = { id: "bc-1", name: "Sample Traders", active: true };
const line = { skuId: "a", qty: 100, unitPrice: 800 };

describe("business orders", () => {
  it("refuses a switched off customer, a repeated SKU and a price that is not money", () => {
    expect(newBusinessOrder({ customer: { ...customer, active: false }, lines: [line] }, ctx).ok).toBe(false);
    expect(newBusinessOrder({ customer, lines: [line, line] }, ctx).ok).toBe(false);
    for (const unitPrice of [0, 0.004, 1.005, Number.NaN]) expect(newBusinessOrder({ customer, lines: [{ ...line, unitPrice }] }, ctx).ok).toBe(false);
    expect(newBusinessOrder({ customer, lines: [{ ...line, unitPrice: 123456789.99 }] }, ctx).ok).toBe(true);
  });

  it("cancelling the rest of a part delivered line closes the order as delivered", () => {
    const made = newBusinessOrder({ customer, lines: [line] }, ctx);
    if (!made.ok) throw new Error(made.error);
    const order = { ...made.order, lines: [{ ...made.order.lines[0]!, shippedQty: 80 }] };
    expect(businessOrderStatus(order)).toBe("part-delivered");
    const step = cancelRest(order, [{ line: 0, qty: 20 }], [], ctx);
    if (!step.ok) throw new Error(step.error);
    expect(step.patch.lines[0]).toMatchObject({ qty: 100, shippedQty: 80, cancelledQty: 20 });
    expect(businessOrderStatus(step.patch)).toBe("delivered");
  });
});
