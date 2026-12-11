import { describe, expect, it } from "vitest";
import type { Style } from "@enzi/domain/product/style";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { RUNNING_LOW, runningLow, sizeGrid, styleColours } from "./views";

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const row = styleColours(seedStyles as unknown as Style[])[0];
const sku = row.skus[2].id;
const other = row.skus[3].id;
const A = "loc-a";
const B = "loc-b";
const C = "loc-c";
const lv = (locationId: string, min: number, skuId = sku) => ({ id: `l-${locationId}-${skuId}`, skuId, locationId, min, max: min + 10, ...stamp });
const ready = (locationId: string, qty: number) => ({ skuId: sku, locationId, state: "ready" as const, ownerId: "co-in", qty, negative: false });

describe("running-low with stock levels at several places", () => {
  it("sums the minimums of every shown place that has a level", () => {
    expect(runningLow([lv(A, 3), lv(B, 4), lv(C, 5)], sku, [A, B, C])).toBe(12);
  });
  it("places not shown do not add their minimum", () => {
    expect(runningLow([lv(A, 3), lv(B, 4), lv(C, 5)], sku, [A, C])).toBe(8);
  });
  it("a shown place without a level adds nothing (no RUNNING_LOW mixed in)", () => {
    expect(runningLow([lv(A, 3)], sku, [A, B])).toBe(3);
  });
  it("levels of another SKU are ignored; with none of its own the SKU falls back to RUNNING_LOW", () => {
    expect(runningLow([lv(A, 3, other)], sku, [A])).toBe(RUNNING_LOW);
  });
  it("min 0 everywhere gives 0, not the fallback", () => {
    expect(runningLow([lv(A, 0), lv(B, 0)], sku, [A, B])).toBe(0);
  });
  it("no places shown falls back to RUNNING_LOW", () => {
    expect(runningLow([lv(A, 3)], sku, [])).toBe(RUNNING_LOW);
  });
  it("the grid flag flips around the summed minimum (both sides)", () => {
    const levels = [lv(A, 3), lv(B, 4)];
    const flagAt = (qa: number, qb: number) => sizeGrid([ready(A, qa), ready(B, qb)], row, [A, B], levels)[2].flag;
    // summed min 7 (3 + 4); boundary is ready < min, the same rule as the levels screen
    expect(flagAt(3, 3)).toBe("low"); // 6
    expect(flagAt(4, 3)).toBe("ok"); // 7 = min
    expect(flagAt(4, 4)).toBe("ok"); // 8
    expect(flagAt(0, 0)).toBe("out");
  });
  it("min 8: 7 is low, 8 is ok (boundary at <)", () => {
    const flagAt = (q: number) => sizeGrid([ready(A, q)], row, [A], [lv(A, 8)])[2].flag;
    expect(flagAt(7)).toBe("low");
    expect(flagAt(8)).toBe("ok");
    expect(flagAt(1)).toBe("low");
  });
  it("without a level the RUNNING_LOW rule is unchanged: 15 is still low, 16 ok", () => {
    const flagAt = (q: number) => sizeGrid([ready(A, q)], row, [A], [])[2].flag;
    expect(flagAt(RUNNING_LOW)).toBe("low");
    expect(flagAt(RUNNING_LOW + 1)).toBe("ok");
  });
  it("a negative ready with a level is out", () => {
    expect(sizeGrid([ready(A, -2)], row, [A], [lv(A, 3)])[2].flag).toBe("out");
  });
  it("with min 0 levels, any piece is ok", () => {
    expect(sizeGrid([ready(A, 1)], row, [A], [lv(A, 0)])[2].flag).toBe("ok");
  });
  it("each size uses its own level: the neighbour size without levels uses RUNNING_LOW", () => {
    const rows = [ready(A, 5), { ...ready(A, 5), skuId: other }];
    const grid = sizeGrid(rows, row, [A], [lv(A, 2)]);
    expect(grid[2].flag).toBe("ok");
    expect(grid[3].flag).toBe("low");
  });
});
