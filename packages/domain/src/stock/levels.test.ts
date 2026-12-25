import { describe, expect, it } from "vitest";
import { belowMin, levelProblems, StockLevelSchema, storeSales4w, suggestions, transfersFromSuggestions, type StockLevel } from "./levels";
import type { Movement } from "./ledger";
import type { Transfer } from "./transfer";

const W = "loc-w";
const A = "loc-a";
const B = "loc-b";
const SKU = "sku-pace-tee-ember-m";

let n = 0;
const mv = (skuId: string, locationId: string, qty: number, state: Movement["state"] = "ready"): Movement =>
  ({ id: `m${n++}`, at: "2026-12-01T00:00:00.000Z", skuId, locationId, state, ownerId: "co-in", qty, kind: "opening", by: "t", createdAt: "", updatedAt: "" }) as Movement;
const lv = (locationId: string, min = 4, max = 10, skuId = SKU): StockLevel => ({ id: `l-${locationId}-${skuId}`, skuId, locationId, min, max, createdAt: "", updatedAt: "" });
const sales = (locationId: string, units: number, skuId = SKU) => ({ skuId, locationId, units });

describe("levels", () => {
  it("validates whole numbers, min >= 0 and max >= min", () => {
    expect(StockLevelSchema.safeParse(lv(A)).success).toBe(true);
    expect(StockLevelSchema.safeParse(lv(A, -1)).success).toBe(false);
    expect(StockLevelSchema.safeParse(lv(A, 5, 4)).success).toBe(false);
    expect(StockLevelSchema.safeParse(lv(A, 1.5, 4)).success).toBe(false);
    expect(levelProblems(lv(A, 5, 4), [])).toHaveLength(1);
    expect(levelProblems(lv(A), [])).toEqual([]);
  });
  it("allows one level per SKU and store", () => {
    expect(levelProblems({ ...lv(A), id: "new" }, [lv(A)])).toHaveLength(1);
    expect(levelProblems(lv(A), [lv(A)])).toEqual([]); // editing itself
    expect(levelProblems({ ...lv(B), id: "new" }, [lv(A)])).toEqual([]);
  });
  it("belowMin is strictly below", () => {
    expect(belowMin({ min: 4 }, 3)).toBe(true);
    expect(belowMin({ min: 4 }, 4)).toBe(false);
  });
});

describe("suggestions", () => {
  it("need is max minus ready, with on-the-way counted as coming", () => {
    const ledger = [mv(SKU, W, 50), mv(SKU, A, 2), mv(SKU, A, 3, "on-the-way")];
    const [s] = suggestions([lv(A)], ledger, [], W, "co-in");
    expect(s).toMatchObject({ need: 5, qty: 5, ready: 2, onTheWay: 3 });
  });
  it("skips a store that is not below min, or whose on-the-way covers max", () => {
    expect(suggestions([lv(A)], [mv(SKU, W, 50), mv(SKU, A, 4)], [], W, "co-in")).toEqual([]);
    expect(suggestions([lv(A)], [mv(SKU, W, 50), mv(SKU, A, 1), mv(SKU, A, 9, "on-the-way")], [], W, "co-in")).toEqual([]);
  });
  it("gives scarce stock to the best-selling store first", () => {
    const ledger = [mv(SKU, W, 12)];
    const out = suggestions([lv(A), lv(B)], ledger, [sales(A, 3), sales(B, 9)], W, "co-in");
    expect(out.find((s) => s.locationId === B)).toMatchObject({ qty: 10 });
    expect(out.find((s) => s.locationId === A)).toMatchObject({ qty: 2, need: 10 });
    expect(out.find((s) => s.locationId === A)!.reason).toMatch(/only 2 of the 10/);
  });
  it("a tie in sales goes to the store that comes first in the levels", () => {
    const ledger = [mv(SKU, W, 10)];
    const out = suggestions([lv(B), lv(A)], ledger, [sales(A, 5), sales(B, 5)], W, "co-in");
    expect(out.find((s) => s.locationId === B)!.qty).toBe(10);
    expect(out.find((s) => s.locationId === A)!.qty).toBe(0);
  });
  it("warehouse out: qty 0 and a similar size is named", () => {
    const ledger = [mv("sku-pace-tee-ember-l", W, 7)];
    const [s] = suggestions([lv(A)], ledger, [], W, "co-in");
    expect(s.qty).toBe(0);
    expect(s.similar).toEqual({ skuId: "sku-pace-tee-ember-l", ready: 7 });
  });
  it("warehouse out: falls back to the same size in another colour, else nothing", () => {
    expect(suggestions([lv(A)], [mv("sku-pace-tee-bone-m", W, 3)], [], W, "co-in")[0].similar).toEqual({ skuId: "sku-pace-tee-bone-m", ready: 3 });
    expect(suggestions([lv(A)], [mv("sku-shift-hoodie-bone-m", W, 3)], [], W, "co-in")[0].similar).toBeUndefined();
  });
  it("counts only the owner's ready stock: co-sg stock gives no supply and no similar hint", () => {
    const sg = (skuId: string, qty: number) => ({ ...mv(skuId, W, qty), ownerId: "co-sg" });
    const [s] = suggestions([lv(A)], [sg(SKU, 20), sg("sku-pace-tee-ember-l", 5), mv("sku-pace-tee-bone-m", W, 3)], [], W, "co-in");
    expect(s.qty).toBe(0);
    expect(s.similar).toEqual({ skuId: "sku-pace-tee-bone-m", ready: 3 });
    expect(suggestions([lv(A)], [sg(SKU, 20)], [], W, "co-in")[0]).not.toHaveProperty("similar");
  });
  it("does not name a similar item when the warehouse had stock that went elsewhere", () => {
    const out = suggestions([lv(A), lv(B)], [mv(SKU, W, 10), mv("sku-pace-tee-ember-l", W, 5)], [sales(A, 9)], W, "co-in");
    expect(out.find((s) => s.locationId === B)).toMatchObject({ qty: 0 });
    expect(out.find((s) => s.locationId === B)).not.toHaveProperty("similar");
  });
});

describe("similar item after allocations", () => {
  const OTHER = "sku-pace-tee-ember-l";
  it("shows what remains of the similar item after this list's own allocations, and drops it when nothing remains", () => {
    const ledger = [mv(OTHER, W, 7)];
    const lvls = [lv(A), lv(B), lv(A, 4, 10, OTHER)];
    const out = suggestions(lvls, ledger, [], W, "co-in");
    // OTHER itself is below min at A and takes 7 of the 7
    expect(out.find((s) => s.skuId === OTHER)!.qty).toBe(7);
    expect(out.filter((s) => s.skuId === SKU).every((s) => !s.similar)).toBe(true);
    const some = suggestions([lv(A), lv(A, 1, 3, OTHER)], [mv(OTHER, W, 7)], [], W, "co-in");
    expect(some.find((s) => s.skuId === SKU)!.similar).toEqual({ skuId: OTHER, ready: 4 });
  });
});

describe("transfersFromSuggestions", () => {
  const ctx = { user: { id: "u1", name: "Rajesh", role: "warehouse" as const }, at: "2026-12-10T00:00:00.000Z" };
  it("makes one requested transfer per store with the right lines", () => {
    const res = transfersFromSuggestions(
      [
        { locationId: A, skuId: SKU, qty: 4 },
        { locationId: B, skuId: SKU, qty: 6 },
        { locationId: A, skuId: "sku-pace-tee-ember-l", qty: 2 },
        { locationId: B, skuId: "sku-pace-tee-ember-s", qty: 0 },
      ],
      W,
      "co-in",
      ctx,
      ["TR-000004"],
    );
    if (!res.ok) throw new Error(res.error);
    expect(res.transfers.map((t) => [t.number, t.toLocationId, t.fromLocationId, t.status])).toEqual([
      ["TR-000005", A, W, "requested"],
      ["TR-000006", B, W, "requested"],
    ]);
    expect(res.transfers[0].lines).toEqual([{ skuId: SKU, qty: 4 }, { skuId: "sku-pace-tee-ember-l", qty: 2 }]);
    expect(res.transfers[1].lines).toEqual([{ skuId: SKU, qty: 6 }]);
  });
  it("refuses when nothing has a quantity, and for a role that cannot request", () => {
    expect(transfersFromSuggestions([{ locationId: A, skuId: SKU, qty: 0 }], W, "co-in", ctx, []).ok).toBe(false);
    const qc = { ...ctx, user: { ...ctx.user, role: "qc" as const } };
    expect(transfersFromSuggestions([{ locationId: A, skuId: SKU, qty: 1 }], W, "co-in", qc, []).ok).toBe(false);
  });
});

describe("storeSales4w", () => {
  const SA = "loc-store-a";
  const SB = "loc-store-b";
  const at = (day: string) => `${day}T12:00:00.000Z`;
  const ev = (kind: "sale" | "sale-return", locationId: string, qty: number, day: string, skuId = SKU) => ({ kind, locationId, qty, at: at(day), skuId });
  const TODAY = "2026-12-11";

  it("counts day 28 (today minus 27) and drops day 29", () => {
    const out = storeSales4w([ev("sale", SA, -2, "2026-11-14"), ev("sale", SA, -5, "2026-11-13"), ev("sale", SA, -1, TODAY)], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 3 }]);
  });
  it("ignores sales after today", () => {
    expect(storeSales4w([ev("sale", SA, -2, "2026-12-10"), ev("sale", SA, -4, "2026-12-12")], TODAY)).toEqual([{ skuId: SKU, locationId: SA, units: 2 }]);
  });
  it("falls back to the 28 days ending at the latest store sale when none is in the window", () => {
    const out = storeSales4w([ev("sale", SA, -2, "2026-09-02"), ev("sale", SA, -3, "2026-09-30"), ev("sale", SB, -1, "2026-09-03"), ev("sale", SA, -9, "2026-08-02")], TODAY);
    expect(out).toEqual([
      { skuId: SKU, locationId: SA, units: 3 },
      { skuId: SKU, locationId: SB, units: 1 },
    ]);
  });
  it("gives nothing without any store sale", () => {
    expect(storeSales4w([], TODAY)).toEqual([]);
    expect(storeSales4w([ev("sale-return", SA, 1, TODAY)], TODAY)).toEqual([{ skuId: SKU, locationId: SA, units: -1 }]);
  });
  it("subtracts returns", () => {
    const out = storeSales4w([ev("sale", SA, -4, "2026-12-01"), ev("sale-return", SA, 1, "2026-12-05")], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 3 }]);
  });
  it("ignores places that are not stores and other kinds", () => {
    const out = storeSales4w([ev("sale", W, -7, "2026-12-01"), ev("sale", "loc-hq", -7, "2026-12-01"), { ...ev("sale", SA, -2, "2026-12-01"), kind: "opening" as never }], TODAY);
    expect(out).toEqual([]);
  });
  it("keeps stores and SKUs apart", () => {
    const out = storeSales4w([ev("sale", SA, -1, "2026-12-01"), ev("sale", SB, -2, "2026-12-01"), ev("sale", SA, -4, "2026-12-01", "sku-other")], TODAY);
    expect(out).toHaveLength(3);
  });
  it("feeds the ranking: the store that sells more is served first, and a new sale changes the order", () => {
    const ledger = [mv(SKU, W, 4)];
    const levels = [lv(SA), lv(SB)];
    const sold = [ev("sale", SA, -3, "2026-12-01"), ev("sale", SB, -9, "2026-12-02")];
    const first = suggestions(levels, ledger, storeSales4w(sold, TODAY), W, "co-in");
    expect([first.find((s) => s.locationId === SB)!.qty, first.find((s) => s.locationId === SA)!.qty]).toEqual([4, 0]);
    const after = suggestions(levels, ledger, storeSales4w([...sold, ev("sale", SA, -10, TODAY)], TODAY), W, "co-in");
    expect([after.find((s) => s.locationId === SA)!.qty, after.find((s) => s.locationId === SB)!.qty]).toEqual([4, 0]);
  });
});

describe("suggestions with open transfers", () => {
  const tr = (status: Transfer["status"], qty: number, pickedQty?: number, ownerId = "co-in", toLocationId = A) =>
    ({ status, ownerId, fromLocationId: W, toLocationId, lines: [{ skuId: SKU, qty, ...(pickedQty === undefined ? {} : { pickedQty }) }] }) as Transfer;
  const run = (ledger: Movement[], ...transfers: Transfer[]) => suggestions([lv(A)], ledger, [], W, "co-in", transfers);

  it("takes what was asked for off the need and off the warehouse", () => {
    const [s] = run([mv(SKU, W, 8), mv(SKU, A, 3), mv(SKU, A, 2, "on-the-way")], tr("requested", 4));
    expect(s).toMatchObject({ asked: 4, need: 1, qty: 1 });
    expect(s.reason).toBe("Below minimum: 3 ready, 2 on the way and 4 already asked for, minimum 4, maximum 10.");
  });
  it("counts the picked quantity, which has already left ready", () => {
    const [s] = run([mv(SKU, W, 8)], tr("picked", 5, 3));
    expect(s).toMatchObject({ asked: 3, need: 7, qty: 7 });
    expect(s.reason).toContain("0 ready and 3 already asked for");
  });
  it("ignores sent, closed, cancelled and other-owner transfers", () => {
    const [s] = run([mv(SKU, W, 50)], tr("dispatched", 5, 5), tr("received-short", 5, 5), tr("cancelled", 5), tr("requested", 5, undefined, "co-sg"));
    expect(s).toMatchObject({ asked: 0, need: 10, qty: 10 });
  });
  it("does not promise a piece another store has already asked for", () => {
    const [s] = run([mv(SKU, W, 6)], tr("requested", 6, undefined, "co-in", B));
    expect(s).toMatchObject({ need: 10, qty: 0 });
  });
  it("suggests nothing once the transfers are created", () => {
    expect(run([mv(SKU, W, 50)], tr("requested", 10))).toEqual([]);
  });
});
