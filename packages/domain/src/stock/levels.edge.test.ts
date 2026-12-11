import { describe, expect, it } from "vitest";
import { belowMin, levelProblems, StockLevelSchema, suggestions, transfersFromSuggestions, type StockLevel } from "./levels";
import type { Movement } from "./ledger";
import type { TransferCtx } from "./transfer";

const W = "loc-w";
const A = "loc-a";
const B = "loc-b";
const C = "loc-c";
const M = "sku-pace-tee-ember-m";
const IN = "co-in";
const SG = "co-sg";

let n = 0;
const mv = (skuId: string, locationId: string, qty: number, state: Movement["state"] = "ready", ownerId = IN): Movement =>
  ({ id: `e${n++}`, at: "2026-12-01T00:00:00.000Z", skuId, locationId, state, ownerId, qty, kind: "opening", by: "t", createdAt: "", updatedAt: "" }) as Movement;
const lv = (locationId: string, min = 4, max = 10, skuId = M): StockLevel => ({ id: `l-${locationId}-${skuId}`, skuId, locationId, min, max, createdAt: "", updatedAt: "" });
const sales = (locationId: string, units: number, skuId = M) => ({ skuId, locationId, units });
const ctxOf = (role: string): TransferCtx => ({ user: { id: `u-${role}`, name: role, role: role as never }, at: "2026-12-10T00:00:00.000Z" });
const at = (out: ReturnType<typeof suggestions>, loc: string, sku = M) => out.find((s) => s.locationId === loc && s.skuId === sku);

describe("StockLevel validation edges", () => {
  it("min = max is valid", () => {
    expect(StockLevelSchema.safeParse(lv(A, 5, 5)).success).toBe(true);
    expect(levelProblems(lv(A, 5, 5), [])).toEqual([]);
  });
  it("min 0 is valid, and so is min 0 / max 0", () => {
    expect(StockLevelSchema.safeParse(lv(A, 0, 3)).success).toBe(true);
    expect(StockLevelSchema.safeParse(lv(A, 0, 0)).success).toBe(true);
    expect(levelProblems(lv(A, 0, 0), [])).toEqual([]);
  });
  it("max one below min is refused; max equal to min is the boundary", () => {
    expect(StockLevelSchema.safeParse(lv(A, 5, 4)).success).toBe(false);
    expect(levelProblems(lv(A, 5, 4), [])).toEqual(["The maximum cannot be below the minimum."]);
  });
  it("min -1 is refused by schema and problems", () => {
    expect(StockLevelSchema.safeParse(lv(A, -1, 4)).success).toBe(false);
    expect(levelProblems(lv(A, -1, 4), [])).toEqual(["The minimum cannot be below zero."]);
  });
  it.each([
    [1.5, 4],
    [1, 4.5],
    [Number.NaN, 4],
    [1, Number.POSITIVE_INFINITY],
  ])("non-integer min/max (%s, %s) is refused", (min, max) => {
    expect(StockLevelSchema.safeParse(lv(A, min, max)).success).toBe(false);
    expect(levelProblems(lv(A, min, max), [])).toEqual(["Use whole numbers."]);
  });
  it("a negative max with min 0 is refused", () => {
    expect(StockLevelSchema.safeParse(lv(A, 0, -1)).success).toBe(false);
    expect(levelProblems(lv(A, 0, -1), [])).toHaveLength(1);
  });
  it("an empty SKU or location is refused by the schema", () => {
    expect(StockLevelSchema.safeParse({ ...lv(A), skuId: "" }).success).toBe(false);
    expect(StockLevelSchema.safeParse({ ...lv(A), locationId: "" }).success).toBe(false);
  });
  it("a duplicate SKU x location is refused alongside a value problem; same SKU other store or other SKU same store is fine", () => {
    const dup = { ...lv(A, 5, 4), id: "new" };
    expect(levelProblems(dup, [lv(A)])).toEqual(["The maximum cannot be below the minimum.", "This store already has a level for this SKU."]);
    expect(levelProblems({ ...lv(A), id: "new", skuId: "sku-pace-tee-ember-l" }, [lv(A)])).toEqual([]);
    expect(levelProblems({ ...lv(B), id: "new" }, [lv(A)])).toEqual([]);
  });
  it("belowMin: min 0 is never below with 0 ready; min = max is below one under", () => {
    expect(belowMin({ min: 0 }, 0)).toBe(false);
    expect(belowMin({ min: 5 }, 4)).toBe(true);
    expect(belowMin({ min: 5 }, 5)).toBe(false);
  });
});

describe("suggestions: need", () => {
  it("min = max: one under gives need 1", () => {
    const [s] = suggestions([lv(A, 5, 5)], [mv(M, W, 50), mv(M, A, 4)], [], W, IN);
    expect(s).toMatchObject({ need: 1, qty: 1 });
  });
  it("min 0 with 0 ready gives no suggestion", () => {
    expect(suggestions([lv(A, 0, 6)], [mv(M, W, 50)], [], W, IN)).toEqual([]);
  });
  it("on-the-way exactly covering max - ready gives no suggestion; one short gives need 1", () => {
    expect(suggestions([lv(A, 4, 10)], [mv(M, W, 50), mv(M, A, 2), mv(M, A, 8, "on-the-way")], [], W, IN)).toEqual([]);
    const [s] = suggestions([lv(A, 4, 10)], [mv(M, W, 50), mv(M, A, 2), mv(M, A, 7, "on-the-way")], [], W, IN);
    expect(s).toMatchObject({ need: 1, qty: 1, onTheWay: 7 });
  });
  it("on-the-way above max still gives no suggestion (no negative need)", () => {
    expect(suggestions([lv(A, 4, 10)], [mv(M, W, 50), mv(M, A, 20, "on-the-way")], [], W, IN)).toEqual([]);
  });
  it("on-the-way at another store does not count for this one", () => {
    const [s] = suggestions([lv(A, 4, 10)], [mv(M, W, 50), mv(M, B, 9, "on-the-way")], [], W, IN);
    expect(s).toMatchObject({ need: 10, onTheWay: 0 });
  });
  it("reserved or held stock at the store is not ready, so it does not lift the store above min", () => {
    const [s] = suggestions([lv(A, 4, 10)], [mv(M, W, 50), mv(M, A, 9, "held")], [], W, IN);
    expect(s).toMatchObject({ ready: 0, need: 10 });
  });
  it("store ready stock of any owner counts as ready at the store", () => {
    expect(suggestions([lv(A, 4, 10)], [mv(M, W, 50), mv(M, A, 4, "ready", SG)], [], W, IN)).toEqual([]);
  });
  it("a level on the warehouse itself is never suggested", () => {
    expect(suggestions([lv(W, 4, 10)], [mv(M, W, 1)], [], W, IN)).toEqual([]);
  });
  it("no levels, empty ledger: no suggestions", () => {
    expect(suggestions([], [], [], W, IN)).toEqual([]);
    expect(suggestions([], [mv(M, W, 5)], [sales(A, 3)], W, IN)).toEqual([]);
  });
});

describe("suggestions: scarce stock ranking", () => {
  it("a store with no sales data is ranked last, even when listed first", () => {
    const out = suggestions([lv(A), lv(B)], [mv(M, W, 10)], [sales(B, 1)], W, IN);
    expect(at(out, B)!.qty).toBe(10);
    expect(at(out, A)!.qty).toBe(0);
    expect(at(out, A)!.reason).toMatch(/went to stores that sell more/);
  });
  it("equal sales: ties go to the store that first appears in levels (three stores)", () => {
    const levels = [lv(C, 4, 10, "sku-pace-tee-ember-l"), lv(B), lv(C), lv(A)];
    const out = suggestions(levels, [mv(M, W, 15)], [sales(A, 5), sales(B, 5), sales(C, 5)], W, IN);
    // store order by first appearance: C, B, A
    expect([at(out, C)!.qty, at(out, B)!.qty, at(out, A)!.qty]).toEqual([10, 5, 0]);
  });
  it("sales rows for the same store and SKU are summed", () => {
    const out = suggestions([lv(A), lv(B)], [mv(M, W, 10)], [sales(A, 4), sales(A, 4), sales(B, 7)], W, IN);
    expect(at(out, A)!.qty).toBe(10);
  });
  it("sales for another SKU do not rank this one", () => {
    const out = suggestions([lv(A), lv(B)], [mv(M, W, 10)], [sales(B, 99, "sku-pace-tee-ember-l")], W, IN);
    expect(at(out, A)!.qty).toBe(10);
    expect(at(out, B)!.qty).toBe(0);
  });
  it("supply exactly equal to total need serves every store in full", () => {
    const out = suggestions([lv(A), lv(B)], [mv(M, W, 20)], [sales(B, 3)], W, IN);
    expect(out.map((s) => [s.locationId, s.qty, s.need])).toEqual([
      [A, 10, 10],
      [B, 10, 10],
    ]);
    for (const s of out) expect(s.reason).not.toMatch(/only|went to|has none/);
    expect(out.some((s) => "similar" in s)).toBe(false);
  });
  it("supply one short of total need shorts the lower seller by 1", () => {
    const out = suggestions([lv(A), lv(B)], [mv(M, W, 19)], [sales(B, 3)], W, IN);
    expect(at(out, B)!.qty).toBe(10);
    expect(at(out, A)!.qty).toBe(9);
    expect(at(out, A)!.reason).toMatch(/only 9 of the 10/);
  });
  it("supply 0: every store gets qty 0 with 'The warehouse has none'", () => {
    const out = suggestions([lv(A), lv(B)], [], [sales(A, 3)], W, IN);
    expect(out.map((s) => s.qty)).toEqual([0, 0]);
    for (const s of out) expect(s.reason).toMatch(/The warehouse has none/);
  });
  it("warehouse stock net to zero (in then out) counts as none", () => {
    const [s] = suggestions([lv(A)], [mv(M, W, 5), mv(M, W, -5)], [], W, IN);
    expect(s.qty).toBe(0);
  });
  it("a negative warehouse balance is treated as 0 supply, never a negative qty", () => {
    const [s] = suggestions([lv(A)], [mv(M, W, -3)], [], W, IN);
    expect(s.qty).toBe(0);
  });
  it("never gives more in total than the warehouse has across stores", () => {
    const out = suggestions([lv(A), lv(B), lv(C)], [mv(M, W, 13)], [sales(A, 1), sales(B, 2), sales(C, 3)], W, IN);
    expect(out.reduce((t, s) => t + s.qty, 0)).toBe(13);
    for (const s of out) expect(s.qty).toBeLessThanOrEqual(s.need);
  });
  it("returns rows in level order regardless of ranking", () => {
    const out = suggestions([lv(A), lv(B)], [mv(M, W, 5)], [sales(B, 9)], W, IN);
    expect(out.map((s) => s.id)).toEqual([`${A}|${M}`, `${B}|${M}`]);
  });
});

describe("suggestions: owner (co-in only)", () => {
  it("a co-sg-only SKU gets qty 0 and 'has none'", () => {
    const [s] = suggestions([lv(A)], [mv(M, W, 40, "ready", SG)], [], W, IN);
    expect(s.qty).toBe(0);
    expect(s.reason).toMatch(/has none/);
  });
  it("co-sg stock does not top up a short co-in supply", () => {
    const [s] = suggestions([lv(A)], [mv(M, W, 3), mv(M, W, 40, "ready", SG)], [], W, IN);
    expect(s.qty).toBe(3);
  });
  it("co-in stock at another place is not supply", () => {
    const [s] = suggestions([lv(A)], [mv(M, B, 40)], [], W, IN);
    expect(s.qty).toBe(0);
  });
});

describe("suggestions: similar item", () => {
  const xs = "sku-pace-tee-ember-xs";
  const xxl = "sku-pace-tee-ember-xxl";
  it("XS: the only neighbour is S", () => {
    const [s] = suggestions([lv(A, 4, 10, xs)], [mv("sku-pace-tee-ember-s", W, 6)], [], W, IN);
    expect(s.similar).toEqual({ skuId: "sku-pace-tee-ember-s", ready: 6 });
  });
  it("XS with no S stock skips to another colour (no wrap-around to XXL)", () => {
    const [s] = suggestions([lv(A, 4, 10, xs)], [mv(xxl, W, 6), mv("sku-pace-tee-bone-xs", W, 2)], [], W, IN);
    expect(s.similar).toEqual({ skuId: "sku-pace-tee-bone-xs", ready: 2 });
  });
  it("XXL: the only neighbour is XL", () => {
    const [s] = suggestions([lv(A, 4, 10, xxl)], [mv("sku-pace-tee-ember-xl", W, 9)], [], W, IN);
    expect(s.similar).toEqual({ skuId: "sku-pace-tee-ember-xl", ready: 9 });
  });
  it("XXL with no XL stock does not wrap to XS", () => {
    const [s] = suggestions([lv(A, 4, 10, xxl)], [mv(xs, W, 9)], [], W, IN);
    expect(s).not.toHaveProperty("similar");
  });
  it("a neighbour size beats another colour in the same size", () => {
    const [s] = suggestions([lv(A)], [mv("sku-pace-tee-bone-m", W, 50), mv("sku-pace-tee-ember-s", W, 1)], [], W, IN);
    expect(s.similar).toEqual({ skuId: "sku-pace-tee-ember-s", ready: 1 });
  });
  it("both neighbours stocked: one of them is named, never another colour", () => {
    const [s] = suggestions([lv(A)], [mv("sku-pace-tee-ember-s", W, 2), mv("sku-pace-tee-ember-l", W, 3), mv("sku-pace-tee-bone-m", W, 9)], [], W, IN);
    expect(["sku-pace-tee-ember-s", "sku-pace-tee-ember-l"]).toContain(s.similar!.skuId);
  });
  it("no neighbour and no other colour with stock: no hint", () => {
    const [s] = suggestions([lv(A)], [mv("sku-pace-tee-bone-l", W, 5), mv("sku-shift-hoodie-ember-m", W, 5)], [], W, IN);
    expect(s).not.toHaveProperty("similar");
  });
  it("another colour whose warehouse ready nets to 0 is not offered", () => {
    const [s] = suggestions([lv(A)], [mv("sku-pace-tee-bone-m", W, 4), mv("sku-pace-tee-bone-m", W, -4)], [], W, IN);
    expect(s).not.toHaveProperty("similar");
  });
  it("neighbour stock at a store (not the warehouse) is not offered", () => {
    const [s] = suggestions([lv(A)], [mv("sku-pace-tee-ember-l", B, 8), mv("sku-pace-tee-bone-m", B, 8)], [], W, IN);
    expect(s).not.toHaveProperty("similar");
  });
  it("neighbour stock that is held, not ready, is not offered", () => {
    const [s] = suggestions([lv(A)], [mv("sku-pace-tee-ember-l", W, 8, "held")], [], W, IN);
    expect(s).not.toHaveProperty("similar");
  });
  it("co-sg-only neighbour and other colour: no hint", () => {
    const [s] = suggestions([lv(A)], [mv("sku-pace-tee-ember-l", W, 8, "ready", SG), mv("sku-pace-tee-bone-m", W, 8, "ready", SG)], [], W, IN);
    expect(s).not.toHaveProperty("similar");
  });
  it("every store short of the SKU gets the same hint", () => {
    const out = suggestions([lv(A), lv(B)], [mv("sku-pace-tee-ember-l", W, 3)], [], W, IN);
    expect(out.map((s) => s.similar)).toEqual([
      { skuId: "sku-pace-tee-ember-l", ready: 3 },
      { skuId: "sku-pace-tee-ember-l", ready: 3 },
    ]);
  });
  it("the hint shows the similar item's stock left after this list's own allocations", () => {
    const L = "sku-pace-tee-ember-l";
    // Ember L: warehouse 10, store B needs 6 of it -> 4 left for the Ember M hint at store A
    const out = suggestions([lv(A), lv(B, 4, 6, L)], [mv(L, W, 10)], [], W, IN);
    expect(at(out, B, L)!.qty).toBe(6);
    expect(at(out, A)!.similar).toEqual({ skuId: L, ready: 4 });
  });
  it("a fully allocated neighbour is skipped for the next candidate", () => {
    const L = "sku-pace-tee-ember-l";
    const out = suggestions([lv(A), lv(B, 4, 10, L)], [mv(L, W, 10), mv("sku-pace-tee-bone-m", W, 3)], [], W, IN);
    expect(at(out, B, L)!.qty).toBe(10);
    expect(at(out, A)!.similar).toEqual({ skuId: "sku-pace-tee-bone-m", ready: 3 });
  });
  it("every candidate fully allocated: no hint", () => {
    const L = "sku-pace-tee-ember-l";
    const out = suggestions([lv(A), lv(B, 4, 10, L)], [mv(L, W, 10)], [], W, IN);
    expect(at(out, A)).not.toHaveProperty("similar");
  });
  it("an unparseable SKU id does not throw and gives no hint", () => {
    const [s] = suggestions([lv(A, 4, 10, "weird")], [], [], W, IN);
    expect(s.qty).toBe(0);
    expect(s).not.toHaveProperty("similar");
  });
});

describe("transfersFromSuggestions edges", () => {
  it.each(["founder", "sourcing", "warehouse", "store"])("%s can create transfers", (role) => {
    const res = transfersFromSuggestions([{ locationId: A, skuId: M, qty: 2 }], W, IN, ctxOf(role), []);
    expect(res.ok).toBe(true);
  });
  it.each(["auditor", "qc", "finance", "designer"])("%s cannot create transfers", (role) => {
    const res = transfersFromSuggestions([{ locationId: A, skuId: M, qty: 2 }], W, IN, ctxOf(role), []);
    expect(res).toEqual({ ok: false, error: "You cannot ask for stock to be sent." });
  });
  it("an empty choice is refused", () => {
    expect(transfersFromSuggestions([], W, IN, ctxOf("warehouse"), []).ok).toBe(false);
  });
  it("only negative or zero quantities are refused", () => {
    const res = transfersFromSuggestions(
      [
        { locationId: A, skuId: M, qty: -2 },
        { locationId: B, skuId: M, qty: 0 },
      ],
      W,
      IN,
      ctxOf("warehouse"),
      [],
    );
    expect(res.ok).toBe(false);
  });
  it("a negative line is dropped, its store gets no transfer", () => {
    const res = transfersFromSuggestions(
      [
        { locationId: A, skuId: M, qty: 3 },
        { locationId: B, skuId: M, qty: -1 },
      ],
      W,
      IN,
      ctxOf("warehouse"),
      [],
    );
    if (!res.ok) throw new Error(res.error);
    expect(res.transfers.map((t) => t.toLocationId)).toEqual([A]);
  });
  it("one store fails validation: nothing is returned (all or nothing)", () => {
    const res = transfersFromSuggestions(
      [
        { locationId: A, skuId: M, qty: 3 },
        { locationId: W, skuId: M, qty: 3 },
      ],
      W,
      IN,
      ctxOf("warehouse"),
      [],
    );
    expect(res.ok).toBe(false);
    expect(res).not.toHaveProperty("transfers");
  });
  it("the same SKU twice for one store is refused", () => {
    const res = transfersFromSuggestions(
      [
        { locationId: A, skuId: M, qty: 1 },
        { locationId: A, skuId: M, qty: 2 },
      ],
      W,
      IN,
      ctxOf("warehouse"),
      [],
    );
    expect(res.ok).toBe(false);
  });
  it("numbers are unique and continue from the highest existing number", () => {
    const res = transfersFromSuggestions(
      [
        { locationId: A, skuId: M, qty: 1 },
        { locationId: B, skuId: M, qty: 1 },
        { locationId: C, skuId: M, qty: 1 },
      ],
      W,
      IN,
      ctxOf("founder"),
      ["TR-000002", "TR-000009"],
    );
    if (!res.ok) throw new Error(res.error);
    expect(res.transfers.map((t) => t.number)).toEqual(["TR-000010", "TR-000011", "TR-000012"]);
    for (const t of res.transfers) expect(t).toMatchObject({ status: "requested", fromLocationId: W, ownerId: IN });
  });
});
