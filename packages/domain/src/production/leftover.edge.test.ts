// E34.7 edges (rules R11-R13, ADR-253, ADR-258): what is free at a factory and where it may go, through real issues and the real ledger check.
import { describe, expect, it } from "vitest";

import { USER_ROLES } from "../masters";
import type { Actor } from "../procurement/requisition";
import { issueMovements } from "../procurement/work-order";
import { balances, MovementSchema, validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import { rollIssueProblem, rollRows } from "../stock/roll";
import { closeOut, orderStock, type ConsumptionRow } from "./close-out";
import { bringBack, leftovers, returnPlaces } from "./leftover";
import type { ProductionOrder } from "./order";

const FAB = "mat-fab";
const LOT = "GRN-1-01";
const ELSEWHERE = "The rest of this roll is at another place; bring it back there.";
const NOT_OURS = "Choose our own warehouse, store or office in the factory's country.";
const NO_QTY = "Enter a quantity above zero.";
const DAY = "2026-12-20T10:00:00.000Z";
const as = (role: Actor["role"] = "sourcing") => ({ user: { id: role, name: role, role }, at: DAY });

const places = [
  { id: "bhi", kind: "warehouse" as const, country: "India", status: "active" as const },
  { id: "store", kind: "store" as const, country: "India" },
  { id: "hq", kind: "office" as const, country: "India" },
  { id: "old", kind: "warehouse" as const, country: "India", status: "inactive" as const },
  { id: "sg", kind: "office" as const, country: "Singapore" },
  { id: "mill", kind: "mill" as const, country: "India" },
  { id: "fac", kind: "factory" as const, country: "India" },
  { id: "fac2", kind: "factory" as const, country: "India" },
  { id: "lanka", kind: "factory" as const, country: "Sri Lanka" },
];
const suppliers = [
  { id: "s-fac", kind: "factory" as const, locationId: "fac" },
  { id: "s-fac2", kind: "factory" as const, locationId: "fac2" },
  { id: "s-lanka", kind: "factory" as const, locationId: "lanka" },
  { id: "s-mill", kind: "mill" as const, locationId: "mill" },
];
type Po = Parameters<typeof leftovers>[0]["pos"][number];
type Line = { qty: number; lotId?: string };

/** A small stock book: every row goes through the check the app uses. */
function book() {
  let ledger: Movement[] = [];
  const pos: Po[] = [];
  let productionOrders: { poId: string; status: ProductionOrder["status"] }[] = [];
  let clock = 0;
  const at = () => new Date(Date.UTC(2026, 11, 1, 10, clock++)).toISOString();
  const post = (rows: NewMovement[]) => {
    expect(validateMovementBatch(ledger, rows)).toEqual([]);
    ledger = [...ledger, ...rows.map((m) => MovementSchema.parse({ ...m, id: `m${clock++}`, createdAt: m.at, updatedAt: m.at }))];
  };
  const b = {
    get ledger() {
      return ledger;
    },
    pos,
    post,
    receive(qty: number, lotId?: string, o: Partial<NewMovement> = {}) {
      post([{ at: at(), skuId: FAB, locationId: "bhi", ownerId: "co-in", kind: "opening", state: "ready", qty, refId: "o", by: "a", ...(lotId ? { lotId } : {}), ...o }]);
      return b;
    },
    order(number: string, status: Po["status"] = "materials-issued", supplierId = "s-fac", companyId = "co-in") {
      pos.push({ id: number, number, status, supplierId, companyId, components: [{ materialId: FAB, qtyPerUnit: 1, uom: "m" }], issues: [] });
      return b;
    },
    issue(number: string, lines: Line[], from = "bhi") {
      const n = pos.findIndex((p) => p.id === number);
      const po = pos[n]!;
      const given = lines.map((l) => ({ materialId: FAB, ...l }));
      const when = at();
      post(issueMovements(po, given, from, suppliers.find((s) => s.id === po.supplierId)!.locationId, "a", when));
      pos[n] = { ...po, issues: [{ id: when, by: "a", at: when, lines: given }, ...(po.issues ?? [])] };
      return b;
    },
    status(number: string, status: Po["status"]) {
      const n = pos.findIndex((p) => p.id === number);
      pos[n] = { ...pos[n]!, status };
      return b;
    },
    production(...rows: typeof productionOrders) {
      productionOrders = rows;
      return b;
    },
    rows: () => leftovers({ movements: ledger, suppliers, pos, productionOrders }),
    row: (lotId?: string, locationId = "fac") => b.rows().find((r) => r.lotId === lotId && r.locationId === locationId)!,
    /** "ok" and written, or the refusal and nothing written. */
    back(qty: number, toLocationId: string, lotId: string | undefined = undefined, from = "fac") {
      const r = bringBack(b.row(lotId, from), { qty, toLocationId }, { ...as(), at: at() }, places);
      if (!r.ok) return r.error;
      post(r.patch);
      return "ok";
    },
    roll: (received = 60) =>
      rollRows({
        receipts: [{ id: "rc", number: "GRN-1", poId: "p", locationId: "bhi", receivedOn: "2026-11-01", status: "posted", lines: [{ materialId: FAB, uom: "m", qty: received, rolls: [{ qty: received, dyeLot: "D" }] }] }] as never,
        ledger,
        pos,
      })[0]!,
    qty: (locationId: string, lotId?: string) => balances(ledger, { skuId: FAB, locationId }).filter((x) => x.lotId === lotId).reduce((t, x) => t + x.qty, 0),
  };
  return b;
}

describe("what is free (R11)", () => {
  it("60 there, 50 for an open order, 10 from a closed one: 10 free, 10.001 and 11 refused, then nothing is left to take", () => {
    const b = book().receive(100).order("PO-1").order("PO-2").issue("PO-1", [{ qty: 50 }]).issue("PO-2", [{ qty: 10 }]).status("PO-2", "closed");
    expect(b.row()).toMatchObject({ factoryId: "s-fac", onHand: 60, held: 50, free: 10, heldFor: ["PO-1"] });
    expect(b.back(11, "bhi")).toBe("Only 10 m is free; the rest is for PO-1.");
    expect(b.back(10.001, "bhi")).toBe("Only 10 m is free; the rest is for PO-1.");
    expect(b.back(10, "bhi")).toBe("ok");
    expect(b.row()).toMatchObject({ onHand: 50, held: 50, free: 0 });
    expect(b.back(0.001, "bhi")).toBe("Only 0 m is free; the rest is for PO-1.");
    expect([b.qty("bhi"), b.qty("fac")]).toEqual([50, 50]);
  });

  it("two open orders hold together and are both named; another factory's order holds nothing here", () => {
    const b = book().receive(200).order("PO-2").order("PO-1").order("PO-3", "closed").order("PO-9", "sent", "s-fac2");
    b.issue("PO-2", [{ qty: 30 }]).issue("PO-1", [{ qty: 20.5 }]).issue("PO-3", [{ qty: 9.5 }]).issue("PO-9", [{ qty: 40 }]);
    expect(b.row()).toMatchObject({ onHand: 60, held: 50.5, free: 9.5, heldFor: ["PO-1", "PO-2"] });
    expect(b.back(10, "bhi")).toBe("Only 9.5 m is free; the rest is for PO-1, PO-2.");
    expect(b.row(undefined, "fac2")).toMatchObject({ onHand: 40, held: 40, free: 0, heldFor: ["PO-9"] });
  });

  it.each([
    ["sent", 60],
    ["materials-issued", 60],
    ["in-production", 60],
    ["partly-received", 60],
    ["received", 0],
    ["closed", 0],
    ["cancelled", 0],
  ] as const)("a work order without a production order, %s: %d held", (status, held) => {
    expect(book().receive(60).order("PO-1").issue("PO-1", [{ qty: 60 }]).status("PO-1", status).row()).toMatchObject({ held, free: 60 - held });
  });

  it("several production orders: it holds until the last one is closed, whatever the work order says", () => {
    const b = book().receive(60).order("PO-1").issue("PO-1", [{ qty: 60 }]).status("PO-1", "received");
    expect(b.production({ poId: "PO-1", status: "closed" }, { poId: "PO-1", status: "planned" }).row().free).toBe(0);
    expect(b.production({ poId: "PO-1", status: "in-production" }, { poId: "PO-1", status: "closed" }).row().free).toBe(0);
    b.status("PO-1", "materials-issued").production({ poId: "PO-1", status: "closed" }, { poId: "PO-1", status: "closed" });
    expect(b.row()).toMatchObject({ held: 0, free: 60, heldFor: [] });
  });

  it("after a close-out with waste only what is left counts, and the other order keeps its share of the roll", () => {
    const b = book().receive(140, LOT).order("PO-1").order("PO-2").issue("PO-1", [{ qty: 100, lotId: LOT }]).issue("PO-2", [{ qty: 40, lotId: LOT }]);
    const order = { id: "prd", number: "PRD-1", status: "in-production", history: [] } as unknown as ProductionOrder;
    const plan: ConsumptionRow[] = [{ materialId: FAB, uom: "m", planned: 80, issued: 100, consumed: 80, leftover: 20, variancePct: 0, supplier: "enzi" }];
    const closed = closeOut({
      order, plan, rows: [{ materialId: FAB, lotId: LOT, consumed: 85, wasted: 5 }], finalPassedQty: 60, receivedGood: 60,
      onHandAtFactory: orderStock(b.pos[0]!, [{ materialId: FAB, lotId: LOT, qty: 140 }], FAB), factoryLocationId: "fac", ownerId: "co-in", ctx: as(),
    });
    if (!closed.ok) throw new Error(closed.error);
    b.post(closed.patch.movements);
    b.production({ poId: "PO-1", status: "closed" }, { poId: "PO-2", status: "in-production" });
    expect(b.row(LOT)).toMatchObject({ onHand: 55, held: 40, free: 15, heldFor: ["PO-2"] });
    expect(b.back(15.5, "bhi", LOT)).toBe("Only 15 m is free; the rest is for PO-2.");
    expect(b.back(15, "bhi", LOT)).toBe("ok");
  });

  it("loose material and rolls are separate rows: only the issued roll is held, and only the chosen row moves", () => {
    const b = book().receive(20).receive(30, LOT).receive(40, "GRN-1-02").order("PO-1").order("PO-2");
    b.issue("PO-1", [{ qty: 20 }, { qty: 30, lotId: LOT }]).issue("PO-2", [{ qty: 40, lotId: "GRN-1-02" }]).status("PO-1", "closed");
    expect(b.rows().map((r) => [r.lotId, r.onHand, r.held, r.free])).toEqual([[undefined, 20, 0, 20], [LOT, 30, 0, 30], ["GRN-1-02", 40, 40, 0]]);
    expect(b.back(12, "store")).toBe("ok");
    expect([b.qty("fac"), b.qty("fac", LOT), b.qty("fac", "GRN-1-02"), b.qty("store"), b.qty("store", LOT)]).toEqual([8, 30, 40, 12, 0]);
  });
});

describe("where it may go (R12, R13)", () => {
  it.each(["ready", "held", "awaiting-inspection", "rejected"] as const)("the rest of the roll is %s at the warehouse: the leftover goes back there only", (state) => {
    const b = book().receive(50, LOT).receive(10, LOT, { state }).order("PO-1").issue("PO-1", [{ qty: 50, lotId: LOT }]).status("PO-1", "closed");
    const row = b.row(LOT);
    expect(row).toMatchObject({ onHand: 50, free: 50, restAt: "bhi" });
    expect(returnPlaces(row, places).map((p) => p.id)).toEqual(["bhi"]);
    expect(b.back(8, "store", LOT)).toBe(ELSEWHERE);
    expect(b.back(8, "sg", LOT)).toBe(ELSEWHERE);
    expect(b.back(8, "bhi", LOT)).toBe("ok");
    expect(b.roll()).toMatchObject({ locationId: "bhi", left: 18 });
    expect(balances(b.ledger, { locationId: "bhi", lotId: LOT, state: "ready" })[0]!.qty).toBe(state === "ready" ? 18 : 8);
  });

  it("the rest is at a place that was switched off: nothing is offered, and nowhere else is accepted", () => {
    const b = book().receive(60, LOT, { locationId: "old" }).order("PO-1").issue("PO-1", [{ qty: 50, lotId: LOT }], "old").status("PO-1", "closed");
    expect(returnPlaces(b.row(LOT), places)).toEqual([]);
    expect(b.back(8, "bhi", LOT)).toBe(ELSEWHERE);
    expect(b.back(8, "old", LOT)).toBe(NOT_OURS);
    expect(b.qty("fac", LOT)).toBe(50);
  });

  it("issued in full to two factories, returned, issued again and returned elsewhere: always one place, and the length adds up", () => {
    const b = book().receive(60, LOT).order("PO-1").order("PO-2", "materials-issued", "s-fac2");
    b.issue("PO-1", [{ qty: 45, lotId: LOT }]).issue("PO-2", [{ qty: 15, lotId: LOT }]).status("PO-1", "closed").status("PO-2", "closed");
    expect(b.roll()).toMatchObject({ left: 0, state: "used-up" });
    expect(b.back(20, "store", LOT)).toBe("ok");
    expect(b.roll()).toMatchObject({ locationId: "store", left: 20, state: "ready" });
    expect(b.back(15, "bhi", LOT, "fac2")).toBe(ELSEWHERE);
    expect(b.back(15, "store", LOT, "fac2")).toBe("ok");
    expect(rollIssueProblem(b.roll(), LOT, 35.001)).toContain("has 35 m left");
    expect(rollIssueProblem(b.roll(), LOT, 35)).toBeNull();
    // the whole roll goes out from its new place, so it is free to come back to any place again
    b.order("PO-3").issue("PO-3", [{ qty: 35, lotId: LOT }], "store").status("PO-3", "closed");
    expect(b.row(LOT)).toMatchObject({ onHand: 60, free: 60 });
    expect(b.row(LOT).restAt).toBeUndefined();
    expect(b.back(60, "hq", LOT)).toBe("ok");
    expect(b.roll()).toMatchObject({ locationId: "hq", left: 60, state: "ready" });
  });

  it("offers only our active warehouse, store and office in the factory's country, and refuses every other place", () => {
    const b = book().receive(60).order("PO-1", "materials-issued").issue("PO-1", [{ qty: 60 }]).status("PO-1", "closed");
    expect(returnPlaces(b.row(), places).map((p) => p.id)).toEqual(["bhi", "store", "hq"]);
    for (const to of ["old", "sg", "mill", "fac", "fac2", "lanka", "gone", ""]) expect(b.back(1, to), to).toBe(NOT_OURS);
    const abroad = book().receive(60).order("PO-1", "materials-issued", "s-lanka").issue("PO-1", [{ qty: 60 }]).status("PO-1", "closed");
    expect(returnPlaces(abroad.row(undefined, "lanka"), places)).toEqual([]);
    expect(abroad.back(1, "bhi", undefined, "lanka")).toBe(NOT_OURS);
  });

  it("each company's material is its own row, is held by its own orders, and keeps its owner on the way back", () => {
    const b = book().receive(30).receive(20, undefined, { ownerId: "co-sg" }).order("PO-IN").order("PO-SG", "materials-issued", "s-fac", "co-sg");
    b.issue("PO-IN", [{ qty: 30 }]).issue("PO-SG", [{ qty: 20 }]).status("PO-SG", "closed");
    const own = (ownerId: string) => b.rows().find((r) => r.ownerId === ownerId)!;
    expect([own("co-in").free, own("co-sg").free]).toEqual([0, 20]);
    const r = bringBack(own("co-sg"), { qty: 20, toLocationId: "bhi", note: "  short run  " }, as(), places);
    if (!r.ok) throw new Error(r.error);
    b.post(r.patch);
    expect(r.patch.map((m) => [m.ownerId, m.locationId, m.state, m.qty, m.reason, m.at])).toEqual([
      ["co-sg", "fac", "ready", -20, "short run", DAY],
      ["co-sg", "bhi", "ready", 20, "short run", DAY],
    ]);
  });
});

describe("the quantity and the right to do it", () => {
  it("0, negative, NaN, endless and less than 0.001 are refused; 0.001 and decimals move exactly", () => {
    const b = book().receive(0.3).order("PO-1").issue("PO-1", [{ qty: 0.1 }]).issue("PO-1", [{ qty: 0.2 }]).status("PO-1", "closed");
    for (const qty of [0, -0, -1, NaN, Infinity, -Infinity, 0.0004]) expect(b.back(qty, "bhi"), String(qty)).toBe(NO_QTY);
    expect(b.row().free).toBe(0.3);
    expect(b.back(0.301, "bhi")).toBe("Only 0.3 m is there.");
    expect(b.back(0.001, "bhi")).toBe("ok");
    expect(b.row().free).toBe(0.299);
    expect(b.back(0.299, "bhi")).toBe("ok");
    expect(b.rows()).toEqual([]);
    expect(b.qty("bhi")).toBe(0.3);
  });

  it.each(USER_ROLES)("%s", (role) => {
    const b = book().receive(5).order("PO-1").issue("PO-1", [{ qty: 5 }]).status("PO-1", "closed");
    const r = bringBack(b.row(), { qty: 5, toLocationId: "bhi" }, as(role), places);
    expect(r.ok ? "ok" : r.error).toBe(["sourcing", "founder"].includes(role) ? "ok" : "Only sourcing or the founder can bring material back.");
  });
});
