import { describe, expect, it } from "vitest";
import type { Transfer } from "../stock/transfer";
import { allocatePicked, combinedPickRows, createBatch, TransferBatchSchema } from "./transfer-batch";

const tr = (id: string, to: string, lines: [string, number][], requestedAt = "2026-12-10T10:00:00.000Z", status = "requested", from = "loc-w") =>
  ({ id, toLocationId: to, fromLocationId: from, status, requestedAt, lines: lines.map(([skuId, qty]) => ({ skuId, qty })) }) as never as Transfer;
const mv = (skuId: string, qty: number, binId?: string, extra: Record<string, unknown> = {}) =>
  ({ skuId, locationId: "loc-w", ...(binId ? { binId } : {}), state: "ready" as const, ownerId: "co", qty, ...extra }) as never as {
    skuId: string; locationId: string; binId?: string; lotId?: string; state: "ready"; ownerId: string; qty: number;
  };
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
};

describe("createBatch edges", () => {
  const ts = [tr("a", "s1", [["x", 1]]), tr("b", "s2", [["x", 1]]), tr("c", "s3", [["x", 1]])];
  const make = (ids: string[], batches: Parameters<typeof createBatch>[2] = [], list = ts) => createBatch({ transferIds: ids, dispatchDay: "Fri" }, list, batches);

  it("an empty list is refused with a sentence", () => {
    expect(make([])).toEqual({ ok: false, error: "Choose at least one transfer." });
  });

  it("a duplicate transfer id is kept once, in first-seen order", () => {
    const r = make(["b", "a", "b", "a"]);
    expect(r).toMatchObject({ ok: true, batch: { transferIds: ["b", "a"] } });
  });

  it("the first batch is TB-000001; numbers continue from the highest, ignoring gaps and foreign prefixes", () => {
    expect(make(["a"])).toMatchObject({ ok: true, batch: { number: "TB-000001", status: "open", dispatchDay: "Fri" } });
    const batches = [
      { number: "TB-000002", status: "dispatched" as const, transferIds: ["z1"] },
      { number: "TB-000007", status: "picked" as const, transferIds: ["z2"] },
      { number: "TR-000099", status: "dispatched" as const, transferIds: ["z3"] },
    ];
    expect(make(["a"], batches)).toMatchObject({ ok: true, batch: { number: "TB-000008" } });
  });

  it.each(["picked", "dispatched", "received", "received-short", "closed", "cancelled"])("a %s transfer is refused", (status) => {
    const list = [...ts, tr("n", "s1", [["x", 1]], undefined, status)];
    expect(make(["a", "n"], [], list)).toEqual({ ok: false, error: "Only requested transfers can go in a batch." });
  });

  it("one unknown id among good ones refuses the whole batch", () => {
    expect(make(["a", "nope"])).toEqual({ ok: false, error: "A chosen transfer could not be found." });
  });

  it("a mixed source place is refused, whichever order the ids come in", () => {
    const list = [...ts, tr("o", "s1", [["x", 1]], undefined, "requested", "loc-other")];
    expect(make(["a", "o"], [], list)).toEqual({ ok: false, error: "A batch picks from one warehouse." });
    expect(make(["o", "a"], [], list)).toEqual({ ok: false, error: "A batch picks from one warehouse." });
    expect(make(["o"], [], list)).toMatchObject({ ok: true });
  });

  it("a transfer already in an open batch is refused; one in a dispatched batch is allowed", () => {
    expect(make(["a", "b"], [{ number: "TB-000001", status: "open", transferIds: ["c", "b"] }])).toEqual({ ok: false, error: "A transfer is already in an open batch." });
    expect(make(["a", "b"], [{ number: "TB-000001", status: "dispatched", transferIds: ["b"] }])).toMatchObject({ ok: true, batch: { number: "TB-000002" } });
  });

  it("an open batch holding other transfers does not block", () => {
    expect(make(["a"], [{ number: "TB-000001", status: "open", transferIds: ["b", "c"] }])).toMatchObject({ ok: true, batch: { transferIds: ["a"] } });
  });

  it("never mutates its inputs", () => {
    const ids = deepFreeze(["a", "b"]);
    const batches = deepFreeze([{ number: "TB-000001", status: "dispatched" as const, transferIds: ["a"] }]);
    expect(() => createBatch({ transferIds: ids, dispatchDay: "Tue" }, deepFreeze([...ts]), batches)).not.toThrow();
  });

  it("the new batch parses once it gets an id and stamps", () => {
    const r = make(["a", "b"]);
    if (!r.ok) throw new Error(r.error);
    expect(TransferBatchSchema.safeParse({ ...r.batch, id: "tb-1", createdAt: "x", updatedAt: "x" }).success).toBe(true);
  });
});

describe("TransferBatchSchema edges", () => {
  const ok = { id: "1", number: "TB-000001", transferIds: ["a"], dispatchDay: "Fri", status: "open", createdAt: "x", updatedAt: "x" };
  const parses = (patch: Record<string, unknown>) => TransferBatchSchema.safeParse({ ...ok, ...patch }).success;

  it("accepts every status and both days", () => {
    for (const status of ["open", "picked", "dispatched"]) expect(parses({ status })).toBe(true);
    for (const dispatchDay of ["Tue", "Fri"]) expect(parses({ dispatchDay })).toBe(true);
  });

  it("refuses other days, other statuses and lower-case days", () => {
    for (const dispatchDay of ["Mon", "Wed", "tue", "fri", ""]) expect(parses({ dispatchDay }), dispatchDay).toBe(false);
    for (const status of ["requested", "closed", "cancelled", ""]) expect(parses({ status }), status).toBe(false);
  });

  it("the number is TB- plus exactly six digits", () => {
    for (const number of ["TB-0001", "TB-0000001", "TR-000001", "tb-000001", "TB-00000A", " TB-000001"]) expect(parses({ number }), number).toBe(false);
  });

  it("needs at least one non-empty transfer id", () => {
    expect(parses({ transferIds: [] })).toBe(false);
    expect(parses({ transferIds: [""] })).toBe(false);
  });
});

describe("combinedPickRows edges", () => {
  it("no transfers gives no rows and nothing unfilled", () => {
    expect(combinedPickRows([], [mv("x", 5, "A-01-01")], "loc-w", "co")).toEqual({ rows: [], unfilled: [] });
  });

  it("three transfers wanting the same SKU against short stock share one budget; unfilled is one merged line", () => {
    const ts = [tr("a", "s1", [["x", 4]]), tr("b", "s2", [["x", 3]]), tr("c", "s3", [["x", 5]])];
    const r = combinedPickRows(ts, [mv("x", 3, "A-01-01"), mv("x", 2, "A-02-01")], "loc-w", "co");
    expect(r.rows.reduce((s, x) => s + x.qty, 0)).toBe(5);
    expect(r.rows).toEqual([
      { skuId: "x", binId: "A-01-01", qty: 3, transferIds: ["a", "b", "c"] },
      { skuId: "x", binId: "A-02-01", qty: 2, transferIds: ["a", "b", "c"] },
    ]);
    expect(r.unfilled).toEqual([{ skuId: "x", qty: 7 }]);
  });

  it("no stock at all: no rows, every SKU unfilled with the full merged ask", () => {
    const ts = [tr("a", "s1", [["x", 2], ["y", 1]]), tr("b", "s2", [["x", 3]])];
    const r = combinedPickRows(ts, [], "loc-w", "co");
    expect(r.rows).toEqual([]);
    expect(r.unfilled).toEqual([{ skuId: "x", qty: 5 }, { skuId: "y", qty: 1 }]);
  });

  it("stock elsewhere, of another owner, or not ready does not count", () => {
    const ledger = [
      mv("x", 9, "A-01-01", { locationId: "loc-other" }),
      mv("x", 9, "A-01-01", { ownerId: "other" }),
      mv("x", 9, "A-01-01", { state: "reserved" }),
      mv("x", 9, "A-01-01", { state: "awaiting-inspection" }),
    ];
    expect(combinedPickRows([tr("a", "s1", [["x", 2]])], ledger, "loc-w", "co")).toEqual({ rows: [], unfilled: [{ skuId: "x", qty: 2 }] });
  });

  it("lots stay apart: one row per bin and lot, each tagged", () => {
    const ts = [tr("a", "s1", [["x", 3]]), tr("b", "s2", [["x", 3]])];
    const ledger = [mv("x", 2, "A-01-01", { lotId: "L1" }), mv("x", 2, "A-01-01", { lotId: "L2" }), mv("x", 5, "B-01-01", { lotId: "L1" })];
    const r = combinedPickRows(ts, ledger, "loc-w", "co");
    expect(r.rows.reduce((s, x) => s + x.qty, 0)).toBe(6);
    expect(r.rows.every((x) => x.lotId && x.binId)).toBe(true);
    expect(new Set(r.rows.map((x) => `${x.binId}|${x.lotId}`)).size).toBe(r.rows.length);
    expect(r.rows.find((x) => x.binId === "B-01-01")).toEqual({ skuId: "x", binId: "B-01-01", lotId: "L1", qty: 2, transferIds: ["a", "b"] });
    expect(r.unfilled).toEqual([]);
  });

  it("path order across SKUs: natural bin order (A-2 before A-10), binned before the receiving area", () => {
    const ts = [tr("a", "s1", [["z", 1], ["y", 1], ["x", 1]])];
    const ledger = [mv("x", 1), mv("y", 1, "A-10-01"), mv("z", 1, "A-02-01")];
    const r = combinedPickRows(ts, ledger, "loc-w", "co");
    expect(r.rows.map((x) => [x.skuId, x.binId])).toEqual([["z", "A-02-01"], ["y", "A-10-01"], ["x", undefined]]);
  });

  it("transferIds name every transfer that needs the SKU, once each, in input order, and nobody else", () => {
    const ts = [tr("c", "s3", [["y", 1]]), tr("a", "s1", [["x", 1], ["x", 2]]), tr("b", "s2", [["y", 1], ["x", 1]])];
    const r = combinedPickRows(ts, [mv("x", 10, "A-01-01"), mv("y", 10, "B-01-01")], "loc-w", "co");
    expect(r.rows).toEqual([
      { skuId: "x", binId: "A-01-01", qty: 4, transferIds: ["a", "b"] },
      { skuId: "y", binId: "B-01-01", qty: 2, transferIds: ["c", "b"] },
    ]);
  });

  it("a negative bin balance counts against the total", () => {
    const r = combinedPickRows([tr("a", "s1", [["x", 5]])], [mv("x", 4, "A-01-01"), mv("x", -3, "B-01-01")], "loc-w", "co");
    expect(r.rows.reduce((s, x) => s + x.qty, 0)).toBe(1);
    expect(r.unfilled).toEqual([{ skuId: "x", qty: 4 }]);
  });

  it("never mutates its inputs", () => {
    const ts = deepFreeze([tr("a", "s1", [["x", 3]]), tr("b", "s2", [["x", 2]])]);
    const ledger = deepFreeze([mv("x", 4, "A-01-01")]);
    expect(() => combinedPickRows(ts, ledger, "loc-w", "co")).not.toThrow();
  });
});

describe("allocatePicked edges", () => {
  const A = tr("a", "s1", [["x", 5]], "2026-12-10T10:00:00.000Z");
  const B = tr("b", "s2", [["x", 5]], "2026-12-10T11:00:00.000Z");
  const q = (r: ReturnType<typeof allocatePicked>, id: string, sku = "x") => r.find((x) => x.transferId === id && x.skuId === sku)!.qty;

  it("no transfers gives no allocations", () => {
    expect(allocatePicked({ x: 5 }, [], [])).toEqual([]);
  });

  it("picked exactly the total ask: everyone in full", () => {
    expect(allocatePicked({ x: 10 }, [A, B], [])).toEqual([
      { transferId: "a", skuId: "x", qty: 5 },
      { transferId: "b", skuId: "x", qty: 5 },
    ]);
  });

  it("picked 0: every transfer still gets a row, all zero", () => {
    expect(allocatePicked({ x: 0 }, [A, B], [{ skuId: "x", locationId: "s1", units: 3 }])).toEqual([
      { transferId: "a", skuId: "x", qty: 0 },
      { transferId: "b", skuId: "x", qty: 0 },
    ]);
  });

  it("picked more than asked is capped at each ask", () => {
    const r = allocatePicked({ x: 11 }, [A, B], []);
    expect([q(r, "a"), q(r, "b")]).toEqual([5, 5]);
  });

  it("one piece short: exactly one piece comes off the lower seller", () => {
    const r = allocatePicked({ x: 9 }, [A, B], [{ skuId: "x", locationId: "s1", units: 4 }, { skuId: "x", locationId: "s2", units: 3 }]);
    expect([q(r, "a"), q(r, "b")]).toEqual([5, 4]);
  });

  it("the lower seller loses its whole ask before the next loses any", () => {
    const r = allocatePicked({ x: 3 }, [A, B], [{ skuId: "x", locationId: "s1", units: 1 }, { skuId: "x", locationId: "s2", units: 2 }]);
    expect([q(r, "a"), q(r, "b")]).toEqual([0, 3]);
  });

  it("a store with no sales history counts as zero and is cut before one with sales", () => {
    const r = allocatePicked({ x: 6 }, [A, B], [{ skuId: "x", locationId: "s1", units: 1 }]);
    expect([q(r, "a"), q(r, "b")]).toEqual([5, 1]);
  });

  it("sales of another SKU at the store do not count", () => {
    const r = allocatePicked({ x: 6 }, [A, B], [{ skuId: "y", locationId: "s2", units: 99 }, { skuId: "x", locationId: "s1", units: 1 }]);
    expect([q(r, "a"), q(r, "b")]).toEqual([5, 1]);
  });

  it("tie on sales: the later request is cut first, whatever the input order", () => {
    const sales = [{ skuId: "x", locationId: "s1", units: 4 }, { skuId: "x", locationId: "s2", units: 4 }];
    expect(allocatePicked({ x: 7 }, [A, B], sales)).toEqual(allocatePicked({ x: 7 }, [B, A], sales).reverse());
    const r = allocatePicked({ x: 7 }, [B, A], sales);
    expect([q(r, "a"), q(r, "b")]).toEqual([5, 2]);
  });

  it("tie on sales and on request time: the one listed later is cut first", () => {
    const C = tr("c", "s3", [["x", 5]], "2026-12-10T10:00:00.000Z");
    const r = allocatePicked({ x: 6 }, [A, C], []);
    expect([q(r, "a"), q(r, "c")]).toEqual([5, 1]);
  });

  it("two transfers to the same store tie on sales; the later request is cut first", () => {
    const B1 = tr("b1", "s1", [["x", 5]], "2026-12-10T12:00:00.000Z");
    const r = allocatePicked({ x: 7 }, [A, B1], [{ skuId: "x", locationId: "s1", units: 50 }]);
    expect([q(r, "a"), q(r, "b1")]).toEqual([5, 2]);
  });

  it("a transfer with the same SKU on two lines gets one allocation for the sum", () => {
    const r = allocatePicked({ x: 4 }, [tr("a", "s1", [["x", 2], ["x", 3]])], []);
    expect(r).toEqual([{ transferId: "a", skuId: "x", qty: 4 }]);
  });

  it("several SKUs are split independently, in first-seen SKU order", () => {
    const ts = [tr("a", "s1", [["y", 2], ["x", 2]], "2026-12-10T10:00:00.000Z"), tr("b", "s2", [["x", 2], ["z", 1]], "2026-12-10T11:00:00.000Z")];
    expect(allocatePicked({ x: 3, y: 1 }, ts, [])).toEqual([
      { transferId: "a", skuId: "y", qty: 1 },
      { transferId: "a", skuId: "x", qty: 2 },
      { transferId: "b", skuId: "x", qty: 1 },
      { transferId: "b", skuId: "z", qty: 0 },
    ]);
  });

  it("a fractional picked count is floored to whole pieces (7.9 → 7, 0.5 → 0)", () => {
    const r = allocatePicked({ x: 7.9 }, [A, B], []);
    expect(r.every((x) => Number.isInteger(x.qty))).toBe(true);
    expect(r.reduce((s, x) => s + x.qty, 0)).toBe(7);
    expect(allocatePicked({ x: 0.5 }, [A, B], []).map((x) => x.qty)).toEqual([0, 0]);
  });

  it("a negative picked count is treated as zero", () => {
    expect(allocatePicked({ x: -3 }, [A, B], []).map((x) => x.qty)).toEqual([0, 0]);
  });

  it("a non-number picked count (NaN) gives whole, non-negative pieces", () => {
    // Recorded: Math.max(0, Math.floor(NaN)) is NaN, so every allocation becomes NaN.
    const r = allocatePicked({ x: Number.NaN }, [A, B], []);
    for (const x of r) expect(Number.isInteger(x.qty) && x.qty >= 0, String(x.qty)).toBe(true);
  });

  it("a prototype key name is not mistaken for a picked count", () => {
    const r = allocatePicked({}, [tr("a", "s1", [["constructor", 2]])], []);
    expect(r).toEqual([{ transferId: "a", skuId: "constructor", qty: 0 }]);
  });

  it("never gives more than picked in total, nor more than asked per store", () => {
    const ts = [A, B, tr("c", "s3", [["x", 3]], "2026-12-10T09:00:00.000Z")];
    const sales = [{ skuId: "x", locationId: "s1", units: 2 }, { skuId: "x", locationId: "s2", units: 7 }, { skuId: "x", locationId: "s3", units: 5 }];
    for (let picked = 0; picked <= 15; picked++) {
      const r = allocatePicked({ x: picked }, ts, sales);
      expect(r.reduce((s, x) => s + x.qty, 0)).toBe(Math.min(picked, 13));
      expect(q(r, "a")).toBeLessThanOrEqual(5);
      expect(q(r, "b")).toBeLessThanOrEqual(5);
      expect(q(r, "c")).toBeLessThanOrEqual(3);
      expect(r.every((x) => x.qty >= 0)).toBe(true);
    }
  });

  it("is deterministic and never mutates its inputs", () => {
    const picked = deepFreeze({ x: 6 });
    const ts = deepFreeze([B, A]);
    const sales = deepFreeze([{ skuId: "x", locationId: "s2", units: 1 }]);
    const before = JSON.stringify([picked, ts, sales]);
    const r1 = allocatePicked(picked, ts, sales);
    const r2 = allocatePicked(picked, ts, sales);
    expect(r1).toEqual(r2);
    expect(JSON.stringify([picked, ts, sales])).toBe(before);
  });
});
