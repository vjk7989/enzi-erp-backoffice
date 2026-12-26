import { describe, expect, it } from "vitest";

import type { Actor } from "../procurement/requisition";
import { issueMovements } from "../procurement/work-order";
import { validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import { rollRows } from "../stock/roll";
import { bringBack, leftovers } from "./leftover";

const user = (role: Actor["role"]): Actor => ({ id: role, name: role, role });
const ctx = { user: user("sourcing"), at: "2026-12-20T10:00:00.000Z" };
const stored = (rows: NewMovement[]): Movement[] => rows.map((m, n) => ({ ...m, id: `m${n}-${m.at}-${m.locationId}-${m.qty}`, createdAt: m.at, updatedAt: m.at }));
const places = [
  { id: "loc-fac", kind: "factory" as const, country: "India" },
  { id: "loc-bhi", kind: "warehouse" as const, country: "India" },
  { id: "loc-sg", kind: "office" as const, country: "Singapore" },
  { id: "loc-store", kind: "store" as const, country: "India" },
];
const suppliers = [{ id: "sup", kind: "factory" as const, locationId: "loc-fac" }];
const at = "2026-12-01T10:00:00.000Z";
const there = (qty: number, lotId?: string) =>
  stored([{ at, skuId: "mat-jersey", locationId: "loc-fac", ownerId: "co-in", kind: "opening", state: "ready", qty, refId: "o", by: "a", ...(lotId ? { lotId } : {}) }]);
const po = (number: string, qty: number, status: "materials-issued" | "received" = "materials-issued", lotId?: string) => ({
  id: number,
  number,
  supplierId: "sup",
  companyId: "co-in",
  status,
  components: [{ materialId: "mat-jersey", qtyPerUnit: 1, uom: "m" as const }],
  issues: [{ id: "i", by: "a", at, lines: [{ materialId: "mat-jersey", qty, ...(lotId ? { lotId } : {}) }] }],
});
const figures = (rows: ReturnType<typeof leftovers>) => rows.map((r) => [r.lotId, r.onHand, r.held, r.free]);

describe("leftovers", () => {
  it("60 m there, 50 m issued to an open order: 10 free (AC 1)", () => {
    const [row] = leftovers({ movements: there(60), suppliers, pos: [po("PO-1", 50)], productionOrders: [] });
    expect(row).toMatchObject({ factoryId: "sup", locationId: "loc-fac", onHand: 60, held: 50, free: 10, uom: "m", heldFor: ["PO-1"] });
    const refused = bringBack(row!, { qty: 11, toLocationId: "loc-bhi" }, ctx, places);
    expect(refused).toEqual({ ok: false, error: "Only 10 m is free; the rest is for PO-1." });
    expect(bringBack(row!, { qty: 10, toLocationId: "loc-bhi" }, ctx, places).ok).toBe(true);
  });

  it("open follows the production order, else the work order's status", () => {
    const run = (status: "materials-issued" | "received", productionOrders: { poId: string; status: "closed" | "in-production" }[]) =>
      leftovers({ movements: there(60), suppliers, pos: [po("PO-1", 50, status)], productionOrders })[0]!.free;
    expect(run("materials-issued", [{ poId: "PO-1", status: "closed" }])).toBe(60);
    expect(run("received", [{ poId: "PO-1", status: "in-production" }])).toBe(10);
    expect(run("received", [])).toBe(60);
  });

  it("holds the issued roll first, and more than the factory has holds everything", () => {
    const movements = [...there(40, "R-01"), ...there(30, "R-02")];
    expect(figures(leftovers({ movements, suppliers, pos: [po("PO-1", 30, "materials-issued", "R-02")], productionOrders: [] }))).toEqual([["R-01", 40, 0, 40], ["R-02", 30, 30, 0]]);
    expect(figures(leftovers({ movements, suppliers, pos: [po("PO-1", 90, "materials-issued", "R-02")], productionOrders: [] }))).toEqual([["R-01", 40, 40, 0], ["R-02", 30, 30, 0]]);
  });
});

describe("bringBack", () => {
  const [row] = leftovers({ movements: there(10), suppliers, pos: [], productionOrders: [] });

  it("refuses another country, a factory, a bad quantity and a role without the right (AC 3)", () => {
    const err = (qty: number, toLocationId: string, role: Actor["role"] = "sourcing") => {
      const r = bringBack(row!, { qty, toLocationId }, { ...ctx, user: user(role) }, places);
      return r.ok ? "ok" : r.error;
    };
    expect(err(5, "loc-sg")).toMatch(/factory's country/);
    expect(err(5, "loc-fac")).toMatch(/factory's country/);
    expect(err(0, "loc-bhi")).toBe("Enter a quantity above zero.");
    expect(err(NaN, "loc-bhi")).toBe("Enter a quantity above zero.");
    expect(err(5, "loc-bhi", "store")).toMatch(/Only sourcing or the founder/);
  });

  it("a returned roll shows its new place and length, and can be issued again (AC 2)", () => {
    const receipts = [{ id: "rc", number: "GRN-1", poId: "p", locationId: "loc-bhi2", receivedOn: "2026-11-01", status: "posted" as const, lines: [{ materialId: "mat-jersey", uom: "m" as const, rolls: [{ qty: 10, dyeLot: "D" }] }] }];
    const movements = there(10, "GRN-1-01");
    const [roll] = leftovers({ movements, suppliers, pos: [], productionOrders: [] });
    const r = bringBack(roll!, { qty: 10, toLocationId: "loc-bhi" }, ctx, places);
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.map((m) => [m.locationId, m.qty, m.state, m.lotId, m.refType])).toEqual([
      ["loc-fac", -10, "ready", "GRN-1-01", "leftover-return"],
      ["loc-bhi", 10, "ready", "GRN-1-01", "leftover-return"],
    ]);
    const after = [...movements, ...stored(r.patch)];
    const [seen] = rollRows({ receipts: receipts as never, ledger: after, pos: [] });
    expect(seen).toMatchObject({ locationId: "loc-bhi", left: 10, state: "ready" });
    const again = issueMovements({ id: "p2", companyId: "co-in" }, [{ materialId: "mat-jersey", qty: 10, lotId: "GRN-1-01" }], "loc-bhi", "loc-fac", "a", ctx.at);
    expect(validateMovementBatch(after, again)).toEqual([]);
  });
});

describe("one roll stays in one of our places", () => {
  const LOT = "GRN-1-01";
  const factories = [...suppliers, { id: "sup2", kind: "factory" as const, locationId: "loc-fac2" }];
  const receipts = [{ id: "rc", number: "GRN-1", poId: "p", locationId: "loc-bhi", receivedOn: "2026-11-01", status: "posted" as const, lines: [{ materialId: "mat-jersey", uom: "m" as const, rolls: [{ qty: 60, dyeLot: "D" }] }] }];
  const received = stored([{ at, skuId: "mat-jersey", locationId: "loc-bhi", lotId: LOT, ownerId: "co-in", kind: "opening", state: "ready", qty: 60, refId: "o", by: "a" }]);
  // the roll number on both rows, as E34.5 writes an issue
  const issue = (ledger: Movement[], qty: number, factory = "loc-fac") => [...ledger, ...stored(issueMovements({ id: "p", companyId: "co-in" }, [{ materialId: "mat-jersey", qty, lotId: LOT }], "loc-bhi", factory, "a", at).map((m) => ({ ...m, lotId: LOT })))];
  const consume = (ledger: Movement[], qty: number) => [...ledger, ...stored([{ at, skuId: "mat-jersey", locationId: "loc-fac", lotId: LOT, ownerId: "co-in", kind: "consumption", state: "ready", qty: -qty, refId: "p", by: "a" }])];
  const rowAt = (movements: Movement[], locationId = "loc-fac") => leftovers({ movements, suppliers: factories, pos: [], productionOrders: [] }).find((r) => r.locationId === locationId)!;
  const back = (ledger: Movement[], to: string, qty: number, from = "loc-fac") => {
    const r = bringBack(rowAt(ledger, from), { qty, toLocationId: to }, ctx, places);
    return r.ok ? [...ledger, ...stored(r.patch)] : r.error;
  };
  const elsewhere = "The rest of this roll is at another place; bring it back there.";
  const shown = (ledger: Movement[]) => rollRows({ receipts: receipts as never, ledger, pos: [] })[0];

  it("part issued: the leftover only goes back to the rest of the roll, and can be issued there", () => {
    const left = consume(issue(received, 50), 42);
    expect(rowAt(left).restAt).toBe("loc-bhi");
    expect(back(left, "loc-store", 8)).toBe(elsewhere);
    const after = back(left, "loc-bhi", 8) as Movement[];
    expect(shown(after)).toMatchObject({ locationId: "loc-bhi", left: 18, state: "ready" });
    expect(validateMovementBatch(after, issueMovements({ id: "p2", companyId: "co-in" }, [{ materialId: "mat-jersey", qty: 18, lotId: LOT }], "loc-bhi", "loc-fac", "a", ctx.at))).toEqual([]);
  });

  it("issued in full: any of our places, and the next leftover from another factory follows the first", () => {
    const out = issue(issue(received, 50), 10, "loc-fac2");
    expect(rowAt(out).restAt).toBeUndefined();
    const first = back(out, "loc-store", 50) as Movement[];
    expect(rowAt(first, "loc-fac2").restAt).toBe("loc-store");
    // the second factory is not in `places`, so give it the first one's country
    const r = (to: string) => bringBack(rowAt(first, "loc-fac2"), { qty: 10, toLocationId: to }, ctx, [...places, { id: "loc-fac2", kind: "factory", country: "India" }]);
    expect(r("loc-bhi")).toEqual({ ok: false, error: elsewhere });
    expect(r("loc-store").ok).toBe(true);
  });
});
