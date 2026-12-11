import { describe, expect, it } from "vitest";
import { PickShortSchema, pickPath, transferPickRows } from "./pick";

const mv = (skuId: string, qty: number, binId?: string, state: "ready" | "held" = "ready") => ({
  skuId, locationId: "loc-w", ...(binId ? { binId } : {}), state, ownerId: "co-1", qty,
});

describe("pickPath", () => {
  it("orders by zone, rack, bin; no bin last", () => {
    const out = pickPath([{ binId: "B-01-01", zone: "z1" }, {}, { binId: "A-02-01", zone: "z2" }, { binId: "A-10-01", zone: "z1" }, { binId: "A-02-01", zone: "z1" }]);
    expect(out.map((r) => `${r.zone ?? ""}:${r.binId ?? ""}`)).toEqual(["z1:A-02-01", "z1:A-10-01", "z1:B-01-01", "z2:A-02-01", ":"]);
  });
});

describe("transferPickRows", () => {
  const ledger = [mv("s1", 3, "B-01-01"), mv("s1", 2, "A-01-02"), mv("s1", 4), mv("s1", 9, "A-01-01", "held")];
  it("takes binned stock in path order, receiving area last", () => {
    const r = transferPickRows([{ skuId: "s1", qty: 7 }], ledger, "loc-w", "co-1");
    expect(r.rows).toEqual([{ skuId: "s1", binId: "A-01-02", qty: 2 }, { skuId: "s1", binId: "B-01-01", qty: 3 }, { skuId: "s1", qty: 2 }]);
    expect(r.unfilled).toEqual([]);
  });
  it("never proposes more than is available", () => {
    const r = transferPickRows([{ skuId: "s1", qty: 20 }, { skuId: "s2", qty: 1 }], ledger, "loc-w", "co-1");
    expect(r.rows.reduce((s, x) => s + x.qty, 0)).toBe(9);
    expect(r.unfilled).toEqual([{ skuId: "s1", qty: 11 }, { skuId: "s2", qty: 1 }]);
  });
});

describe("PickShortSchema", () => {
  const ok = { id: "p1", at: "2026-01-01T00:00:00.000Z", by: "Rajesh", locationId: "loc-w", skuId: "s1", qty: 1, reason: "Not on shelf", refType: "shipment", refId: "shp-1", createdAt: "x", updatedAt: "x" };
  it("accepts a record and refuses a blank reason or bad ref type", () => {
    expect(PickShortSchema.safeParse(ok).success).toBe(true);
    expect(PickShortSchema.safeParse({ ...ok, reason: " " }).success).toBe(false);
    expect(PickShortSchema.safeParse({ ...ok, refType: "order" }).success).toBe(false);
  });
});

describe("fixes", () => {
  it("same-SKU lines share one budget", () => {
    const r = transferPickRows([{ skuId: "s1", qty: 4 }, { skuId: "s1", qty: 4 }], [mv("s1", 3, "A-01-01"), mv("s1", 3, "B-01-01")], "loc-w", "co-1");
    expect(r.rows.reduce((s, x) => s + x.qty, 0)).toBe(6);
    expect(r.unfilled).toEqual([{ skuId: "s1", qty: 2 }]);
  });
  it("refuses a fractional short", () => {
    expect(PickShortSchema.safeParse({ id: "p", at: "2026-01-01T00:00:00.000Z", by: "R", locationId: "l", skuId: "s", qty: 0.5, reason: "x", refType: "shipment", refId: "r", createdAt: "x", updatedAt: "x" }).success).toBe(false);
  });
});
