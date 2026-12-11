import { describe, expect, it } from "vitest";
import { allocatePicked, combinedPickRows, createBatch, TransferBatchSchema } from "./transfer-batch";

const tr = (id: string, to: string, lines: [string, number][], requestedAt = "2026-12-10T10:00:00.000Z", status = "requested", from = "loc-w") =>
  ({ id, toLocationId: to, fromLocationId: from, status, requestedAt, lines: lines.map(([skuId, qty]) => ({ skuId, qty })) }) as never as import("../stock/transfer").Transfer;
const mv = (skuId: string, qty: number, binId?: string) => ({ skuId, locationId: "loc-w", ...(binId ? { binId } : {}), state: "ready" as const, ownerId: "co", qty });

describe("createBatch", () => {
  const ts = [tr("a", "s1", [["x", 1]]), tr("b", "s2", [["x", 1]]), tr("c", "s2", [["x", 1]], undefined, "picked"), tr("d", "s2", [["x", 1]], undefined, "requested", "loc-other")];
  it("numbers it and opens it", () => {
    const r = createBatch({ transferIds: ["a", "b"], dispatchDay: "Tue" }, ts, [{ number: "TB-000003", status: "dispatched", transferIds: ["z"] }]);
    expect(r).toEqual({ ok: true, batch: { number: "TB-000004", transferIds: ["a", "b"], dispatchDay: "Tue", status: "open" } });
  });
  it("refuses empty, unknown, not-requested, mixed warehouses and a transfer already in an open batch", () => {
    const no = (ids: string[], batches: never[] = []) => createBatch({ transferIds: ids, dispatchDay: "Fri" }, ts, batches).ok;
    expect(no([])).toBe(false);
    expect(no(["zz"])).toBe(false);
    expect(no(["c"])).toBe(false);
    expect(no(["a", "d"])).toBe(false);
    expect(no(["a"], [{ number: "TB-000001", status: "open", transferIds: ["a"] }] as never)).toBe(false);
    expect(no(["a"], [{ number: "TB-000001", status: "picked", transferIds: ["a"] }] as never)).toBe(true);
  });
  it("refuses a dispatch day other than Tuesday or Friday", () => {
    const r = createBatch({ transferIds: ["a"], dispatchDay: "Mon" as never }, ts, []);
    expect(r).toEqual({ ok: false, error: "Batches dispatch on Tuesday or Friday." });
  });
  it("the schema needs a TB number and a Tue or Fri day", () => {
    const ok = { id: "1", number: "TB-000001", transferIds: ["a"], dispatchDay: "Tue", status: "open", createdAt: "x", updatedAt: "x" };
    expect(TransferBatchSchema.safeParse(ok).success).toBe(true);
    expect(TransferBatchSchema.safeParse({ ...ok, dispatchDay: "Mon" }).success).toBe(false);
  });
});

describe("combinedPickRows", () => {
  it("merges SKUs across transfers, takes them in bin-path order and says who needs each row", () => {
    const ts = [tr("a", "s1", [["x", 3], ["y", 1]]), tr("b", "s2", [["x", 2]])];
    const ledger = [mv("x", 4, "B-01-01"), mv("x", 4, "A-01-01"), mv("y", 5)];
    const r = combinedPickRows(ts, ledger, "loc-w", "co");
    expect(r.rows).toEqual([
      { skuId: "x", binId: "A-01-01", qty: 4, transferIds: ["a", "b"] },
      { skuId: "x", binId: "B-01-01", qty: 1, transferIds: ["a", "b"] },
      { skuId: "y", qty: 1, transferIds: ["a"] },
    ]);
    expect(r.unfilled).toEqual([]);
  });
  it("shows a shortfall as unfilled", () => {
    const r = combinedPickRows([tr("a", "s1", [["x", 3]]), tr("b", "s2", [["x", 3]])], [mv("x", 4, "A-01-01")], "loc-w", "co");
    expect(r.unfilled).toEqual([{ skuId: "x", qty: 2 }]);
  });
});

describe("allocatePicked", () => {
  const ts = [tr("a", "s1", [["x", 5]], "2026-12-10T10:00:00.000Z"), tr("b", "s2", [["x", 5]], "2026-12-10T11:00:00.000Z")];
  const q = (r: ReturnType<typeof allocatePicked>, id: string) => r.find((x) => x.transferId === id)!.qty;
  it("gives everyone their ask when there is enough, never more", () => {
    const r = allocatePicked({ x: 50 }, ts, []);
    expect([q(r, "a"), q(r, "b")]).toEqual([5, 5]);
  });
  it("cuts the lower 4-week seller first", () => {
    const r = allocatePicked({ x: 7 }, ts, [{ skuId: "x", locationId: "s1", units: 2 }, { skuId: "x", locationId: "s2", units: 9 }]);
    expect([q(r, "a"), q(r, "b")]).toEqual([2, 5]);
  });
  it("on a tie the later request is cut first; whole pieces only", () => {
    const r = allocatePicked({ x: 7.9 }, ts, []);
    expect([q(r, "a"), q(r, "b")]).toEqual([5, 2]);
  });
  it("a SKU nothing was picked for gets zero", () => {
    expect(allocatePicked({}, ts, []).map((r) => r.qty)).toEqual([0, 0]);
  });
});
