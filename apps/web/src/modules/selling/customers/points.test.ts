import type { Order } from "@enzi/domain/sales/order";
import type { Shipment } from "@enzi/domain/sales/shipment";
import { describe, expect, it } from "vitest";
import { pointStartFrom } from "./points";

const entry = (ref: string) => ({ at: "2026-12-01", customerId: "c1", kind: "earn" as const, points: 10, ref });
const order = (shippedQty: number) => ({ id: "o1", number: "ENZ-100001", lines: [{ skuId: "a", qty: 2, unitPrice: 100, reservedQty: 0, shippedQty, cancelledQty: 0, returnedQty: 0 }] }) satisfies Pick<Order, "id" | "number" | "lines">;
const parcel = (status: Shipment["status"], at?: string) =>
  ({ orderId: "o1", status, updatedAt: "2026-12-02T06:00:00.000Z", history: at ? [{ at, by: "x", text: "Delivered" }] : [] }) as unknown as Shipment;
const first = parcel("delivered", "2026-12-04T06:00:00.000Z");
const second = parcel("delivered", "2026-12-07T06:00:00.000Z");

describe("pointStartFrom", () => {
  it("starts a till sale and an unknown order on the entry's day", () => {
    expect(pointStartFrom([order(0)], [])(entry("BD-R-0001"))).toBe("2026-12-01");
  });
  it("waits until the whole order is delivered", () => {
    expect(pointStartFrom([order(0)], [])(entry("ENZ-100001"))).toBeNull();
    expect(pointStartFrom([order(1)], [first])(entry("ENZ-100001"))).toBeNull();
    expect(pointStartFrom([order(2)], [first, parcel("shipped")])(entry("ENZ-100001"))).toBeNull();
  });
  it("starts at the last delivery; a parcel that came back does not count", () => {
    expect(pointStartFrom([order(2)], [second, first])(entry("ENZ-100001"))).toBe("2026-12-07");
    expect(pointStartFrom([order(2)], [first, parcel("rto-received")])(entry("ENZ-100001"))).toBe("2026-12-04");
  });
});
