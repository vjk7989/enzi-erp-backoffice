// S3.3.3 edge: shipment domain (create, pick list, transitions, order status, cancel/resize while held).
// From the diff + plan S3.3.3, ADR-032 + addenda, ADR-034 d1-2 and the accepted spec.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { binMove, onHand, stateChange, validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import { policy } from "../policy";
import { cancelLines, changeSize, ORDER_REF, orderStatus, reserve, WEB_LOCATION_ID, WEB_OWNER_ID, type Order } from "./order";
import {
  confirmPicked,
  createShipment,
  daysWithoutNews,
  markDelivered,
  markLost,
  markUndelivered,
  nextShipmentNumber,
  outForDelivery,
  packShipment,
  pickList,
  receiveRto,
  SHIPMENT_STATUSES,
  ShipmentSchema,
  shipShipment,
  type Shipment,
  type ShipmentStatus,
  type ShipmentStep,
} from "./shipment";

const AT = "2026-12-11T10:00:00.000Z";
const ctx = { at: AT, by: "Neha" };
let n = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-se-${++n}`, createdAt: AT, updatedAt: AT });
const stock = (skuId: string, qty: number, over: Partial<NewMovement> = {}): Movement =>
  stamp({ at: AT, skuId, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "opening", by: "sys", ...over });
const line = (skuId: string, qty: number, over: Partial<Order["lines"][number]> = {}) => ({
  skuId, qty, unitPrice: 999, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...over,
});
const shipTo = { name: "A", line: "x", city: "Pune", stateCode: "MH", pin: "411001" };
type O = { id: string; number: string; shipTo: typeof shipTo; lines: Order["lines"] };
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error((r as never as { error: string }).error);
  return r as Extract<T, { ok: true }>;
};
const err = (r: { ok: boolean }) => {
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: string }).error;
};
const add = (ledger: readonly Movement[], ms: readonly NewMovement[]) => [...ledger, ...ms.map(stamp)];
const WEB = { locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID } as const;
const reservedAt = (ledger: readonly Movement[], skuId: string, binId?: string) =>
  onHand(ledger, { ...WEB, skuId, state: "reserved", ...(binId ? { binId } : {}) });

/** Reserves `lines` for order `id` against `ledger`; returns the reserved order and the new ledger. */
function reserved(lines: Order["lines"], ledger: Movement[], id = "o1", number = "ENZ-100245"): { order: O; ledger: Movement[] } {
  const base = { id, number, shipTo, lines };
  const r = ok(reserve(base, ledger, ctx));
  return { order: { ...base, lines: r.patch.lines }, ledger: add(ledger, r.movements) };
}
/** s1: 4 reserved from bin B1; s2: 2 reserved unbinned; s3 free stock for size changes. */
const setup = () => reserved([line("s1", 4), line("s2", 2)], [stock("s1", 10, { binId: "B1" }), stock("s1", 3, { binId: "B2" }), stock("s2", 10), stock("s3", 10)]);

let seq = 0;
const create = (o: O, ledger: Movement[], lines: { skuId: string; qty: number }[], shipments: Shipment[] = []) => {
  seq++;
  return createShipment(o, lines, shipments, ledger, { ...ctx, id: `sh-${seq}`, number: nextShipmentNumber(shipments.map((s) => s.number)) });
};
const mk = (o: O, ledger: Movement[], lines: { skuId: string; qty: number }[], shipments: Shipment[] = []) => ok(create(o, ledger, lines, shipments)).shipment;
const apply = (s: Shipment, r: ShipmentStep): Shipment => ({ ...s, ...ok(r).patch });
const ship = { carrier: "Delhivery", trackingNo: "DLV123", shippedAt: "2026-12-11" };
const toPacked = (o: O, s: Shipment) => {
  const p = apply(s, confirmPicked(s, ctx));
  return apply(p, packShipment(p, o, ctx));
};
/** Ships `s` and returns the shipment, the order with the patch, and the ledger with the sale movements. */
const doShip = (o: O, ledger: Movement[], s: Shipment) => {
  const r = ok(shipShipment(s, o, ledger, ship, ctx));
  return { s: { ...s, ...r.patch }, order: { ...o, lines: r.orderPatch!.lines }, ledger: add(ledger, r.movements), r };
};
const at = (s: Shipment, status: ShipmentStatus, attempts: Shipment["attempts"] = []): Shipment => ({ ...s, status, attempts });
const deepFreeze = <T>(x: T): T => {
  if (x && typeof x === "object") {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
};

describe("edge: constants and numbering", () => {
  it("has the ten statuses in order and 3 delivery attempts", () => {
    expect(SHIPMENT_STATUSES).toEqual(["pick", "picked", "packed", "shipped", "out-for-delivery", "delivered", "undelivered", "rto-in-transit", "rto-received", "lost"]);
    expect(policy("selling.deliveryAttempts")).toBe(3);
  });

  it.each([
    [[], "SHP-000001"],
    [["SHP-000009"], "SHP-000010"],
    [["SHP-999998"], "SHP-999999"],
    [["SHP-000005", "SHP-000002"], "SHP-000006"],
    [["SHP-12", "SHP-0000001", "shp-000004", " SHP-000004"], "SHP-000001"],
  ])("after %j comes %s", (existing, want) => {
    expect(nextShipmentNumber(existing)).toBe(want);
  });

  it("the shipment schema refuses a bad number, an empty line list and a fractional qty", () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 1 }]);
    expect(ShipmentSchema.safeParse(s).success).toBe(true);
    expect(ShipmentSchema.safeParse({ ...s, number: "SHP-1" }).success).toBe(false);
    expect(ShipmentSchema.safeParse({ ...s, lines: [] }).success).toBe(false);
    expect(ShipmentSchema.safeParse({ ...s, lines: [{ skuId: "s1", qty: 0.5 }] }).success).toBe(false);
  });
});

describe("edge: createShipment limits", () => {
  it("two open shipments split the reserved qty; a third asking for 1 more is refused", () => {
    const { order, ledger } = setup();
    const a = mk(order, ledger, [{ skuId: "s1", qty: 2 }]);
    const b = mk(order, ledger, [{ skuId: "s1", qty: 2 }], [a]);
    expect(b.number).toBe("SHP-000002");
    expect(err(create(order, ledger, [{ skuId: "s1", qty: 1 }], [a, b]))).toMatch(/Only 0 reserved pieces of s1/);
    // s2 is untouched by the s1 shipments
    expect(mk(order, ledger, [{ skuId: "s2", qty: 2 }], [a, b]).lines).toEqual([{ skuId: "s2", qty: 2 }]);
  });

  it.each(["pick", "picked", "packed"] as const)("an open shipment at %s holds its pieces", (status) => {
    const { order, ledger } = setup();
    const a = at(mk(order, ledger, [{ skuId: "s1", qty: 4 }]), status);
    expect(err(create(order, ledger, [{ skuId: "s1", qty: 1 }], [a]))).toMatch(/Only 0/);
  });

  it.each(["shipped", "out-for-delivery", "delivered", "undelivered", "rto-in-transit", "rto-received"] as const)(
    "a %s shipment no longer holds reserved pieces (the order lines carry the shipped qty)",
    (status) => {
      const { order, ledger } = setup();
      const a = at(mk(order, ledger, [{ skuId: "s1", qty: 4 }]), status);
      expect(create(order, ledger, [{ skuId: "s1", qty: 4 }], [a]).ok).toBe(true);
    },
  );

  it("another order's open shipment does not limit this order", () => {
    const { order, ledger } = setup();
    const other = { ...mk(order, ledger, [{ skuId: "s1", qty: 4 }]), orderId: "o-other" };
    expect(create(order, ledger, [{ skuId: "s1", qty: 4 }], [other]).ok).toBe(true);
  });

  it("exactly the reserved qty is allowed, one more is refused", () => {
    const { order, ledger } = setup();
    expect(create(order, ledger, [{ skuId: "s1", qty: 4 }]).ok).toBe(true);
    expect(err(create(order, ledger, [{ skuId: "s1", qty: 5 }]))).toMatch(/Only 4/);
  });

  it("a waiting line (nothing reserved) cannot be shipped", () => {
    const { order, ledger } = reserved([line("s1", 3)], [stock("s1", 2)]);
    expect(order.lines[0].reservedQty).toBe(0);
    expect(err(create(order, ledger, [{ skuId: "s1", qty: 1 }]))).toMatch(/Only 0 reserved pieces of s1/);
  });

  it("a part-waiting line ships only its reserved part", () => {
    const { order, ledger } = reserved([line("s1", 5)], [stock("s1", 5)]);
    expect(order.lines[0].reservedQty).toBe(3);
    expect(create(order, ledger, [{ skuId: "s1", qty: 3 }]).ok).toBe(true);
    expect(err(create(order, ledger, [{ skuId: "s1", qty: 4 }]))).toMatch(/Only 3/);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("refuses qty %s", (qty) => {
    const { order, ledger } = setup();
    expect(err(create(order, ledger, [{ skuId: "s1", qty }]))).toMatch(/whole number/);
  });

  it("refuses empty, unknown, blank-sku and duplicate lines", () => {
    const { order, ledger } = setup();
    expect(err(create(order, ledger, []))).toMatch(/Choose what to ship/);
    expect(err(create(order, ledger, [{ skuId: "zz", qty: 1 }]))).toMatch(/zz is not on the order/);
    expect(err(create(order, ledger, [{ skuId: "", qty: 1 }]))).toMatch(/not on the order/);
    expect(err(create(order, ledger, [{ skuId: "s2", qty: 1 }, { skuId: "s1", qty: 1 }, { skuId: "s2", qty: 1 }]))).toMatch(/s2 is listed twice/);
  });

  it("is refused when the order lines claim a reservation the ledger does not hold", () => {
    const { order, ledger } = setup();
    const empty = ledger.filter((m) => !(m.refType === ORDER_REF && m.skuId === "s1"));
    expect(err(create(order, empty, [{ skuId: "s1", qty: 1 }]))).toMatch(/not there to pick/);
  });

  it("a fresh shipment is at pick with one history entry, no attempts, no carrier", () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 1 }, { skuId: "s2", qty: 2 }]);
    expect(s).toMatchObject({ status: "pick", orderId: "o1", attempts: [], createdAt: AT, updatedAt: AT, history: [{ at: AT, by: "Neha", text: "Shipment created" }] });
    expect(s.carrier).toBeUndefined();
    expect(s.trackingNo).toBeUndefined();
    expect(s.shippedAt).toBeUndefined();
  });

  it("after a first shipment ships, a second one takes the rest and no more", () => {
    let { order, ledger } = setup();
    const first = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 3 }]));
    const shipped = doShip(order, ledger, first);
    order = shipped.order;
    ledger = shipped.ledger;
    expect(order.lines[0]).toMatchObject({ shippedQty: 3, reservedQty: 1 });
    expect(err(create(order, ledger, [{ skuId: "s1", qty: 2 }], [shipped.s]))).toMatch(/Only 1/);
    const second = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 1 }], [shipped.s]));
    const again = doShip(order, ledger, second);
    expect(again.order.lines[0]).toMatchObject({ shippedQty: 4, reservedQty: 0 });
    expect(reservedAt(again.ledger, "s1")).toBe(0);
  });
});

describe("edge: pickList", () => {
  it("lists unbinned first, then bins in code order, splitting across them", () => {
    const base = [stock("s1", 2, { binId: "B9" }), stock("s1", 2, { binId: "B10" }), stock("s1", 2), stock("s1", 2, { binId: "A1" })];
    const { order, ledger } = reserved([line("s1", 6)], base);
    expect(order.lines[0].reservedQty).toBe(6);
    expect(pickList(order, [{ skuId: "s1", qty: 6 }], ledger)).toEqual([
      { skuId: "s1", qty: 2 },
      { skuId: "s1", binId: "A1", qty: 2 },
      { skuId: "s1", binId: "B10", qty: 2 },
    ]);
    // B9 kept the 2-piece online buffer as ready stock, so nothing reserved sits there
    expect(reservedAt(ledger, "s1", "B9")).toBe(0);
  });

  it("follows the reserved pieces after a bin move", () => {
    const { order, ledger } = setup();
    const moved = add(ledger, binMove({ ...WEB, skuId: "s1", state: "reserved", fromBin: "B1", toBin: "C7", qty: 4, at: AT, by: "w", refType: "bin-move", refId: "bm1" }));
    expect(pickList(order, [{ skuId: "s1", qty: 4 }], moved)).toEqual([{ skuId: "s1", binId: "C7", qty: 4 }]);
  });

  it("splits when only part of the reserved stock was moved", () => {
    const { order, ledger } = setup();
    const moved = add(ledger, binMove({ ...WEB, skuId: "s1", state: "reserved", fromBin: "B1", toBin: "A0", qty: 1, at: AT, by: "w", refType: "bin-move", refId: "bm1" }));
    expect(pickList(order, [{ skuId: "s1", qty: 4 }], moved)).toEqual([
      { skuId: "s1", binId: "A0", qty: 1 },
      { skuId: "s1", binId: "B1", qty: 3 },
    ]);
  });

  it("carries the lot of the reserved pieces", () => {
    const { order, ledger } = reserved([line("s1", 2)], [stock("s1", 5, { binId: "B1", lotId: "LOT-7" })]);
    expect(pickList(order, [{ skuId: "s1", qty: 2 }], ledger)).toEqual([{ skuId: "s1", binId: "B1", lotId: "LOT-7", qty: 2 }]);
  });

  it("never takes more than this order has reserved, even with another order's reservation in the same bin", () => {
    const a = reserved([line("s1", 2)], [stock("s1", 10, { binId: "B1" })], "oA");
    const b = reserved([line("s1", 3)], a.ledger, "oB");
    expect(reservedAt(b.ledger, "s1", "B1")).toBe(5);
    expect(pickList(a.order, [{ skuId: "s1", qty: 2 }], b.ledger)).toEqual([{ skuId: "s1", binId: "B1", qty: 2 }]);
    expect(pickList(a.order, [{ skuId: "s1", qty: 3 }], b.ledger)).toBeNull();
    expect(err(create(a.order, b.ledger, [{ skuId: "s1", qty: 3 }]))).toMatch(/Only 2/);
  });

  it("uses this order's bin, not the bin of another order's reservation", () => {
    // oA reserves 3 from B1; oB then reserves 1 from B2 (B1 is empty of ready stock).
    const a = reserved([line("s1", 3)], [stock("s1", 3, { binId: "B1" }), stock("s1", 3, { binId: "B2" })], "oA");
    const b = reserved([line("s1", 1)], a.ledger, "oB");
    expect(onHand(b.ledger.filter((m) => m.refId === "oB"), { skuId: "s1", state: "reserved", binId: "B2" })).toBe(1);
    expect(pickList(b.order, [{ skuId: "s1", qty: 1 }], b.ledger)).toEqual([{ skuId: "s1", binId: "B2", qty: 1 }]);
  });

  it("own-bin partial move: own bin first (capped by what is there now), the moved part from where it went", () => {
    const a = reserved([line("s1", 3)], [stock("s1", 3, { binId: "B5" }), stock("s1", 5, { binId: "B6" })], "oA");
    const b = reserved([line("s1", 3)], a.ledger, "oB");
    expect(reservedAt(b.ledger, "s1", "B5")).toBe(3);
    expect(reservedAt(b.ledger, "s1", "B6")).toBe(3);
    const moved = add(b.ledger, binMove({ ...WEB, skuId: "s1", state: "reserved", fromBin: "B6", toBin: "A1", qty: 1, at: AT, by: "w", refType: "bin-move", refId: "bm1" }));
    expect(pickList(b.order, [{ skuId: "s1", qty: 3 }], moved)).toEqual([
      { skuId: "s1", binId: "A1", qty: 1 },
      { skuId: "s1", binId: "B6", qty: 2 },
    ]);
    // oA is untouched by the move and still picks only its own bin
    expect(pickList(a.order, [{ skuId: "s1", qty: 3 }], moved)).toEqual([{ skuId: "s1", binId: "B5", qty: 3 }]);
    // a part-shipment of oB takes its own bin only
    expect(pickList(b.order, [{ skuId: "s1", qty: 2 }], moved)).toEqual([{ skuId: "s1", binId: "B6", qty: 2 }]);
  });

  it("records: the shortfall falls back in bin code order, even to another order's bin before the moved-to bin", () => {
    const a = reserved([line("s1", 3)], [stock("s1", 3, { binId: "B5" }), stock("s1", 5, { binId: "B6" })], "oA");
    const b = reserved([line("s1", 3)], a.ledger, "oB");
    const moved = add(b.ledger, binMove({ ...WEB, skuId: "s1", state: "reserved", fromBin: "B6", toBin: "C9", qty: 1, at: AT, by: "w", refType: "bin-move", refId: "bm1" }));
    expect(pickList(b.order, [{ skuId: "s1", qty: 3 }], moved)).toEqual([
      { skuId: "s1", binId: "B5", qty: 1 },
      { skuId: "s1", binId: "B6", qty: 2 },
    ]);
    // shipping oB that way still leaves oA's 3 pieces to pick (B5 2 + C9 1) and the guard accepts both
    const sB = toPacked(b.order, mk(b.order, moved, [{ skuId: "s1", qty: 3 }]));
    const rB = ok(shipShipment(sB, b.order, moved, ship, ctx));
    expect(validateMovementBatch(moved, rB.movements)).toEqual([]);
    const after = add(moved, rB.movements);
    expect(pickList(a.order, [{ skuId: "s1", qty: 3 }], after)).toEqual([
      { skuId: "s1", binId: "B5", qty: 2 },
      { skuId: "s1", binId: "C9", qty: 1 },
    ]);
  });

  it("is null for an order with no reservation, and [] for no lines", () => {
    const { ledger } = setup();
    expect(pickList({ id: "nobody" }, [{ skuId: "s1", qty: 1 }], ledger)).toBeNull();
    expect(pickList({ id: "o1" }, [], ledger)).toEqual([]);
  });

  it("is null when the order's reservation was already sold out of the ledger", () => {
    const { order, ledger } = setup();
    const s = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 4 }]));
    const after = doShip(order, ledger, s).ledger;
    expect(pickList(order, [{ skuId: "s1", qty: 1 }], after)).toBeNull();
  });
});

describe("edge: every transition from every status", () => {
  const allowed: Record<string, readonly ShipmentStatus[]> = {
    confirmPicked: ["pick"],
    packShipment: ["picked"],
    shipShipment: ["packed"],
    outForDelivery: ["shipped", "undelivered"],
    markDelivered: ["out-for-delivery"],
    markUndelivered: ["out-for-delivery"],
    receiveRto: ["rto-in-transit"],
  };
  const target: Record<string, ShipmentStatus> = {
    confirmPicked: "picked",
    packShipment: "packed",
    shipShipment: "shipped",
    outForDelivery: "out-for-delivery",
    markDelivered: "delivered",
    markUndelivered: "undelivered",
    receiveRto: "rto-received",
  };
  const run = (fn: string, s: Shipment, o: O, ledger: Movement[]): ShipmentStep => {
    switch (fn) {
      case "confirmPicked": return confirmPicked(s, ctx);
      case "packShipment": return packShipment(s, o, ctx);
      case "shipShipment": return shipShipment(s, o, ledger, ship, ctx);
      case "outForDelivery": return outForDelivery(s, o, ctx);
      case "markDelivered": return markDelivered(s, o, ctx);
      case "markUndelivered": return markUndelivered(s, "door locked", ctx);
      default: return receiveRto(s, ctx);
    }
  };
  const cases = Object.keys(allowed).flatMap((fn) => SHIPMENT_STATUSES.map((st) => [fn, st] as const));
  it.each(cases)("%s from %s", (fn, status) => {
    const { order, ledger } = setup();
    const s = at(mk(order, ledger, [{ skuId: "s1", qty: 2 }]), status);
    const r = run(fn, s, order, ledger);
    if (allowed[fn].includes(status)) {
      expect(ok(r).patch.status).toBe(target[fn]);
      expect(ok(r).patch.history).toHaveLength(s.history.length + 1);
      expect(ok(r).patch.updatedAt).toBe(AT);
    } else {
      expect(err(r)).toBe(`A shipment that is ${status} cannot be ${{
        confirmPicked: "marked picked", packShipment: "packed", shipShipment: "shipped", outForDelivery: "sent out for delivery",
        markDelivered: "marked delivered", markUndelivered: "marked undelivered", receiveRto: "received back",
      }[fn]}.`);
    }
  });

  it("shipping twice is refused and writes nothing the second time", () => {
    const { order, ledger } = setup();
    const s = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 2 }]));
    const once = doShip(order, ledger, s);
    const twice = shipShipment(once.s, once.order, once.ledger, ship, ctx);
    expect(err(twice)).toMatch(/shipped cannot be shipped/);
    expect("movements" in twice).toBe(false);
  });

  it("only shipShipment writes movements and an order patch; only packShipment an invoice source", () => {
    const { order, ledger } = setup();
    let s = mk(order, ledger, [{ skuId: "s1", qty: 1 }]);
    const p1 = ok(confirmPicked(s, ctx));
    expect(p1).toMatchObject({ movements: [], messages: [] });
    expect(p1.orderPatch).toBeUndefined();
    expect(p1.invoiceSource).toBeUndefined();
    s = { ...s, ...p1.patch };
    const p2 = ok(packShipment(s, order, ctx));
    expect(p2.movements).toEqual([]);
    expect(p2.messages).toEqual([]);
    expect(p2.orderPatch).toBeUndefined();
    s = { ...s, ...p2.patch };
    const p3 = ok(shipShipment(s, order, ledger, ship, ctx));
    expect(p3.invoiceSource).toBeUndefined();
    s = { ...s, ...p3.patch };
    const p4 = ok(outForDelivery(s, order, ctx));
    expect(p4.movements).toEqual([]);
    expect(p4.orderPatch).toBeUndefined();
  });
});

describe("edge: packShipment invoice source", () => {
  it("prices each shipment line from the order line and carries the state code", () => {
    const base = { id: "oP", number: "ENZ-100300", shipTo: { ...shipTo, stateCode: "DL" }, lines: [line("s1", 3, { unitPrice: 2299 }), line("s2", 1, { unitPrice: 0 })] };
    const r = ok(reserve(base, [stock("s1", 10), stock("s2", 10)], ctx));
    const ledger = add([stock("s1", 10), stock("s2", 10)], r.movements);
    const order = { ...base, lines: r.patch.lines };
    const s = apply(mk(order, ledger, [{ skuId: "s2", qty: 1 }, { skuId: "s1", qty: 2 }]), confirmPicked(mk(order, ledger, [{ skuId: "s2", qty: 1 }, { skuId: "s1", qty: 2 }]), ctx));
    const src = ok(packShipment(s, order, ctx)).invoiceSource!;
    expect(src).toEqual({
      shipmentId: s.id, shipmentNumber: s.number, orderId: "oP", orderNumber: "ENZ-100300", stateCode: "DL",
      lines: [{ skuId: "s2", qty: 1, unitPrice: 0 }, { skuId: "s1", qty: 2, unitPrice: 2299 }],
    });
  });
});

describe("edge: shipShipment input", () => {
  const packedOne = () => {
    const { order, ledger } = setup();
    return { order, ledger, s: toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 1 }])) };
  };

  it.each(["", " ", "\t", "\n  "])("a carrier of %j is refused", (carrier) => {
    const { order, ledger, s } = packedOne();
    expect(err(shipShipment(s, order, ledger, { ...ship, carrier }, ctx))).toBe("Enter the carrier.");
  });

  it.each(["", " ", "\t"])("a tracking number of %j is refused", (trackingNo) => {
    const { order, ledger, s } = packedOne();
    expect(err(shipShipment(s, order, ledger, { ...ship, trackingNo }, ctx))).toBe("Enter the tracking number.");
  });

  it.each(["", "2026-12-1", "11-12-2026", "2026-12-11T10:00:00.000Z", "2026/12/11"])("a shipped date of %j is refused", (shippedAt) => {
    const { order, ledger, s } = packedOne();
    expect(err(shipShipment(s, order, ledger, { ...ship, shippedAt }, ctx))).toBe("Pick the shipping date.");
  });

  it("trims carrier and tracking before storing them and in the message", () => {
    const { order, ledger, s } = packedOne();
    const r = ok(shipShipment(s, order, ledger, { ...ship, carrier: "  Blue Dart ", trackingNo: "\tBD-9 " }, ctx));
    expect(r.patch).toMatchObject({ carrier: "Blue Dart", trackingNo: "BD-9" });
    expect(r.messages).toEqual([{ event: "shipped", ctx: { at: AT, refType: "shipment", refId: s.id, orderNumber: "ENZ-100245", carrier: "Blue Dart", trackingNo: "BD-9" } }]);
    expect(r.patch.history!.at(-1)).toEqual({ at: AT, by: "Neha", text: "Shipped with Blue Dart, tracking BD-9" });
  });

  it.each(["2099-01-01", "2026-12-12"])("a shipped date after today (%s) is refused", (shippedAt) => {
    const { order, ledger, s } = packedOne();
    const noon = { ...ctx, at: new Date(2026, 11, 11, 12).toISOString() };
    expect(err(shipShipment(s, order, ledger, { ...ship, shippedAt }, noon))).toBe("The shipping date cannot be after today.");
  });

  it.each(["2026-12-11", "2026-12-10", "2024-02-29"])("a shipped date of today or before (%s) is accepted", (shippedAt) => {
    const { order, ledger, s } = packedOne();
    const noon = { ...ctx, at: new Date(2026, 11, 11, 12).toISOString() };
    expect(ok(shipShipment(s, order, ledger, { ...ship, shippedAt }, noon)).patch.shippedAt).toBe(shippedAt);
  });

  it("today is the local day of ctx.at, just before and just after local midnight", () => {
    const { order, ledger, s } = packedOne();
    const late = { ...ctx, at: new Date(2026, 11, 11, 23, 59, 59).toISOString() };
    const early = { ...ctx, at: new Date(2026, 11, 12, 0, 0, 1).toISOString() };
    expect(err(shipShipment(s, order, ledger, { ...ship, shippedAt: "2026-12-12" }, late))).toMatch(/after today/);
    expect(shipShipment(s, order, ledger, { ...ship, shippedAt: "2026-12-12" }, early).ok).toBe(true);
  });

  it.each(["2026-13-45", "2026-02-29", "2026-04-31", "2026-00-10", "2026-12-00"])("a non-calendar date %s is refused", (shippedAt) => {
    const { order, ledger, s } = packedOne();
    expect(err(shipShipment(s, order, ledger, { ...ship, shippedAt }, ctx))).toBe("Pick the shipping date.");
  });

  it("checks the status before the input (an unpacked shipment with blank carrier gets the status error)", () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 1 }]);
    expect(err(shipShipment(s, order, ledger, { ...ship, carrier: "" }, ctx))).toMatch(/pick cannot be shipped/);
  });
});

describe("edge: shipShipment movements and the guard", () => {
  it("writes one sale out of reserved per pick row, ref sales-order + order id, and the guard accepts them", () => {
    const { order, ledger } = reserved([line("s1", 4), line("s2", 1)], [stock("s1", 3, { binId: "B1" }), stock("s1", 3, { binId: "B2" }), stock("s2", 5, { lotId: "L1" })]);
    const s = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 4 }, { skuId: "s2", qty: 1 }]));
    const r = ok(shipShipment(s, order, ledger, ship, ctx));
    expect(r.movements).toEqual([
      expect.objectContaining({ kind: "sale", state: "reserved", skuId: "s1", binId: "B1", qty: -3, locationId: "loc-bhiwandi", ownerId: "co-in", refType: "sales-order", refId: "o1", at: AT, by: "Neha" }),
      expect.objectContaining({ kind: "sale", state: "reserved", skuId: "s1", binId: "B2", qty: -1, refType: "sales-order", refId: "o1" }),
      expect.objectContaining({ kind: "sale", state: "reserved", skuId: "s2", lotId: "L1", qty: -1, refType: "sales-order", refId: "o1" }),
    ]);
    expect(r.movements[2].binId).toBeUndefined();
    expect(validateMovementBatch(ledger, r.movements)).toEqual([]);
    const after = add(ledger, r.movements);
    expect(reservedAt(after, "s1")).toBe(0);
    expect(reservedAt(after, "s2")).toBe(0);
    expect(r.orderPatch!.lines.map((l) => [l.reservedQty, l.shippedQty])).toEqual([[0, 4], [0, 1]]);
  });

  it("ships from the bin the reserved pieces were moved to", () => {
    const { order, ledger } = setup();
    const s = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 4 }]));
    const moved = add(ledger, binMove({ ...WEB, skuId: "s1", state: "reserved", fromBin: "B1", toBin: "C7", qty: 4, at: AT, by: "w", refType: "bin-move", refId: "bm1" }));
    const r = ok(shipShipment(s, order, moved, ship, ctx));
    expect(r.movements).toEqual([expect.objectContaining({ binId: "C7", qty: -4 })]);
    expect(reservedAt(add(moved, r.movements), "s1", "B1")).toBe(0);
    expect(reservedAt(add(moved, r.movements), "s1", "C7")).toBe(0);
  });

  it("is refused (nothing written) when the reserved stock was taken out of reserved by someone else", () => {
    const { order, ledger } = setup();
    const s = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 4 }]));
    // reserved -> ready under another reference: the order's own movements still say 4, the place holds 1
    const taken = add(ledger, stateChange({ ...WEB, skuId: "s1", binId: "B1", from: "reserved", to: "ready", qty: 3, at: AT, by: "x", refType: "count", refId: "c1" }));
    const r = shipShipment(s, order, taken, ship, ctx);
    expect(err(r)).toBeTruthy();
    expect("movements" in r).toBe(false);
  });

  it("is refused when the order lines no longer hold that many reserved pieces", () => {
    const { order, ledger } = setup();
    const s = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 4 }]));
    const thin = { ...order, lines: order.lines.map((l, i) => (i === 0 ? { ...l, reservedQty: 3 } : l)) };
    expect(err(shipShipment(s, thin, ledger, ship, ctx))).toMatch(/no longer has 4 reserved pieces of s1/);
  });

  it("two orders sharing a bin both ship and reserved never goes below zero", () => {
    const a = reserved([line("s1", 2)], [stock("s1", 10, { binId: "B1" })], "oA");
    const b = reserved([line("s1", 3)], a.ledger, "oB", "ENZ-100246");
    let ledger = b.ledger;
    for (const o of [a.order, b.order]) {
      const s = toPacked(o, mk(o, ledger, [{ skuId: "s1", qty: o.lines[0].reservedQty }]));
      const r = ok(shipShipment(s, o, ledger, ship, ctx));
      expect(validateMovementBatch(ledger, r.movements)).toEqual([]);
      ledger = add(ledger, r.movements);
    }
    expect(reservedAt(ledger, "s1")).toBe(0);
    expect(onHand(ledger, { ...WEB, skuId: "s1", state: "ready" })).toBe(5);
  });
});

describe("edge: delivery attempts and RTO", () => {
  const shipped = () => {
    const { order, ledger } = setup();
    const s = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 1 }]));
    return { order, s: doShip(order, ledger, s).s };
  };

  it("attempts 1 and 2 leave it undelivered, the 3rd sends it to rto-in-transit, each with its reason", () => {
    const { order, s: s0 } = shipped();
    let s = s0;
    for (const i of [1, 2, 3]) {
      s = apply(s, outForDelivery(s, order, ctx));
      const r = ok(markUndelivered(s, `  reason ${i} `, ctx));
      expect(r.messages).toEqual([]);
      expect(r.movements).toEqual([]);
      s = { ...s, ...r.patch };
      expect(s.attempts.at(-1)).toEqual({ at: AT, reason: `reason ${i}` });
      expect(s.history.at(-1)!.text).toBe(`Attempt ${i} failed: reason ${i}`);
      expect(s.status).toBe(i < 3 ? "undelivered" : "rto-in-transit");
    }
    expect(s.attempts).toHaveLength(3);
    expect(err(markUndelivered(s, "again", ctx))).toMatch(/rto-in-transit cannot be marked undelivered/);
    expect(err(markDelivered(s, order, ctx))).toBeTruthy();
    const back = ok(receiveRto(s, ctx));
    expect(back.patch.status).toBe("rto-received");
    expect(back.movements).toEqual([]);
    s = { ...s, ...back.patch };
    expect(err(receiveRto(s, ctx))).toMatch(/rto-received cannot be received back/);
  });

  it("delivered after one failed attempt keeps the attempt on record", () => {
    const { order, s: s0 } = shipped();
    let s = apply(s0, outForDelivery(s0, order, ctx));
    s = apply(s, markUndelivered(s, "no one home", ctx));
    expect(err(markDelivered(s, order, ctx))).toMatch(/undelivered cannot be marked delivered/);
    s = apply(s, outForDelivery(s, order, ctx));
    const d = ok(markDelivered(s, order, ctx));
    s = { ...s, ...d.patch };
    expect(s.status).toBe("delivered");
    expect(s.attempts).toEqual([{ at: AT, reason: "no one home" }]);
    expect(d.messages).toEqual([{ event: "delivered", ctx: { at: AT, refType: "shipment", refId: s.id, orderNumber: "ENZ-100245" } }]);
  });

  it("delivered after two failed attempts", () => {
    const { order, s: s0 } = shipped();
    let s = s0;
    for (const r of ["a", "b"]) {
      s = apply(s, outForDelivery(s, order, ctx));
      s = apply(s, markUndelivered(s, r, ctx));
    }
    s = apply(s, outForDelivery(s, order, ctx));
    expect(apply(s, markDelivered(s, order, ctx))).toMatchObject({ status: "delivered", attempts: [{ reason: "a" }, { reason: "b" }] });
  });

  it.each(["", "   ", "\t\n"])("an undelivered reason of %j is refused", (reason) => {
    const { order, s: s0 } = shipped();
    const s = apply(s0, outForDelivery(s0, order, ctx));
    expect(err(markUndelivered(s, reason, ctx))).toBe("Say why it was not delivered.");
  });

  it("each out-for-delivery sends its message again", () => {
    const { order, s: s0 } = shipped();
    let s = s0;
    const events: string[] = [];
    for (let i = 0; i < 2; i++) {
      const o = ok(outForDelivery(s, order, ctx));
      events.push(...o.messages.map((m) => m.event));
      s = { ...s, ...o.patch };
      s = apply(s, markUndelivered(s, "x", ctx));
    }
    expect(events).toEqual(["out-for-delivery", "out-for-delivery"]);
  });

  it.each(SHIPMENT_STATUSES.filter((x) => x !== "rto-in-transit"))("receiveRto from %s is refused", (status) => {
    const { s } = shipped();
    expect(err(receiveRto(at(s, status), ctx))).toBe(`A shipment that is ${status} cannot be received back.`);
  });
});

describe("edge: orderStatus with shipments", () => {
  const L = (qty: number, over: Partial<Order["lines"][number]> = {}) => line("s1", qty, over);
  const st = (...xs: string[]) => xs.map((status) => ({ status }));

  it("without shipments (omitted or []) is the same as before", () => {
    const cases = [
      { lines: [L(2, { reservedQty: 2 })] },
      { lines: [L(2, { reservedQty: 1 })] },
      { lines: [L(2, { shippedQty: 1, reservedQty: 1 })] },
      { lines: [L(2, { shippedQty: 2 })] },
      { lines: [L(2, { cancelledQty: 2 })] },
    ];
    expect(cases.map((o) => orderStatus(o))).toEqual(["reserved", "waiting", "partly-shipped", "shipped", "cancelled"]);
    expect(cases.map((o) => orderStatus(o, []))).toEqual(["reserved", "waiting", "partly-shipped", "shipped", "cancelled"]);
  });

  it("picked and packed show while nothing has shipped; packed wins over picked; pick does not change it", () => {
    const o = { lines: [L(4, { reservedQty: 4 })] };
    expect(orderStatus(o, st("pick"))).toBe("reserved");
    expect(orderStatus(o, st("picked"))).toBe("picked");
    expect(orderStatus(o, st("packed"))).toBe("packed");
    expect(orderStatus(o, st("picked", "packed"))).toBe("packed");
    expect(orderStatus(o, st("pick", "picked"))).toBe("picked");
  });

  it("records: a packed shipment shows packed even while another line still waits", () => {
    expect(orderStatus({ lines: [L(4, { reservedQty: 2 })] }, st("packed"))).toBe("packed");
  });

  it("partly shipped plus an open packed shipment stays partly-shipped", () => {
    const o = { lines: [L(4, { shippedQty: 2, reservedQty: 2 })] };
    expect(orderStatus(o, st("shipped", "packed"))).toBe("partly-shipped");
    expect(orderStatus(o, st("delivered", "picked"))).toBe("partly-shipped");
  });

  it("all shipped with one delivered and one still moving is shipped", () => {
    const o = { lines: [L(2, { shippedQty: 2 }), line("s2", 1, { shippedQty: 1 })] };
    expect(orderStatus(o, st("delivered", "shipped"))).toBe("shipped");
    expect(orderStatus(o, st("delivered", "out-for-delivery"))).toBe("shipped");
    expect(orderStatus(o, st("delivered", "undelivered"))).toBe("shipped");
    expect(orderStatus(o, st("delivered", "delivered"))).toBe("delivered");
  });

  it("records: an RTO shipment keeps the order at shipped", () => {
    const o = { lines: [L(2, { shippedQty: 2 })] };
    expect(orderStatus(o, st("rto-in-transit"))).toBe("shipped");
    expect(orderStatus(o, st("rto-received"))).toBe("shipped");
    expect(orderStatus(o, st("delivered", "rto-received"))).toBe("shipped");
  });

  it("delivered needs everything sent: every shipment delivered but a line still open is partly-shipped", () => {
    expect(orderStatus({ lines: [L(4, { shippedQty: 2, reservedQty: 2 })] }, st("delivered"))).toBe("partly-shipped");
  });

  it("a partly cancelled order whose rest is shipped and delivered is delivered", () => {
    const o = { lines: [L(4, { cancelledQty: 1, shippedQty: 3 }), line("s2", 1, { cancelledQty: 1 })] };
    expect(orderStatus(o, st("delivered"))).toBe("delivered");
  });

  it("a fully cancelled order stays cancelled whatever the shipments say", () => {
    expect(orderStatus({ lines: [L(2, { cancelledQty: 2 })] }, st("delivered"))).toBe("cancelled");
    expect(orderStatus({ lines: [L(2, { cancelledQty: 2 })] }, st("packed"))).toBe("cancelled");
  });

  it("follows the real flow: reserved -> picked -> packed -> partly-shipped -> shipped -> delivered", () => {
    let { order, ledger } = setup();
    let s = mk(order, ledger, [{ skuId: "s1", qty: 4 }, { skuId: "s2", qty: 2 }]);
    expect(orderStatus(order, [s])).toBe("reserved");
    s = apply(s, confirmPicked(s, ctx));
    expect(orderStatus(order, [s])).toBe("picked");
    s = apply(s, packShipment(s, order, ctx));
    expect(orderStatus(order, [s])).toBe("packed");
    const r = doShip(order, ledger, s);
    order = r.order;
    ledger = r.ledger;
    s = r.s;
    expect(orderStatus(order, [s])).toBe("shipped");
    s = apply(s, outForDelivery(s, order, ctx));
    expect(orderStatus(order, [s])).toBe("shipped");
    s = apply(s, markDelivered(s, order, ctx));
    expect(orderStatus(order, [s])).toBe("delivered");
    expect(ledger.length).toBeGreaterThan(0);
  });
});

describe("edge: cancelLines and changeSize while a shipment is open", () => {
  it("a cancel is limited to the free part; the message names the shipment", () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 3 }]);
    const r = ok(cancelLines(order, [{ line: 0, qty: 1 }], ledger, ctx, [s]));
    expect(r.patch.lines[0]).toMatchObject({ cancelledQty: 1, reservedQty: 3 });
    expect(onHand(r.movements, { state: "reserved" })).toBe(-1);
    expect(err(cancelLines(order, [{ line: 0, qty: 2 }], ledger, ctx, [s]))).toBe(
      "3 pieces of s1 are being packed for shipment SHP-000001; only 1 can be cancelled.",
    );
  });

  it("waiting pieces can be cancelled while the reserved ones are held", () => {
    const { order, ledger } = reserved([line("s1", 5)], [stock("s1", 5)]);
    expect(order.lines[0]).toMatchObject({ reservedQty: 3 });
    const s = mk(order, ledger, [{ skuId: "s1", qty: 3 }]);
    const r = ok(cancelLines(order, [{ line: 0, qty: 2 }], ledger, ctx, [s]));
    expect(r.movements).toEqual([]);
    expect(r.patch.lines[0]).toMatchObject({ cancelledQty: 2, reservedQty: 3 });
    expect(err(cancelLines(order, [{ line: 0, qty: 3 }], ledger, ctx, [s]))).toMatch(/only 2 can be cancelled/);
  });

  it("two cancels of the same line add up against the free part", () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 3 }]);
    expect(err(cancelLines(order, [{ line: 0, qty: 1 }, { line: 0, qty: 1 }], ledger, ctx, [s]))).toMatch(/being packed/);
  });

  it("two open shipments: both numbers are named and their pieces add up", () => {
    const { order, ledger } = setup();
    const a = mk(order, ledger, [{ skuId: "s1", qty: 2 }]);
    const b = at(mk(order, ledger, [{ skuId: "s1", qty: 1 }], [a]), "packed");
    expect(err(cancelLines(order, [{ line: 0, qty: 2 }], ledger, ctx, [a, b]))).toBe(
      "3 pieces of s1 are being packed for shipment SHP-000001, SHP-000002; only 1 can be cancelled.",
    );
    expect(err(changeSize(order, 0, "s3", ledger, ctx, [a, b]))).toBe("3 pieces of s1 are being packed for shipment SHP-000001, SHP-000002; the size cannot change.");
  });

  it("a held line does not block a cancel of another line", () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 4 }]);
    expect(ok(cancelLines(order, [{ line: 1, qty: 2 }], ledger, ctx, [s])).patch.lines[1].cancelledQty).toBe(2);
    expect(changeSize(order, 1, "s3", ledger, ctx, [s]).ok).toBe(true);
  });

  it.each(["shipped", "out-for-delivery", "delivered", "undelivered", "rto-in-transit", "rto-received"] as const)(
    "a %s shipment does not hold pieces for cancel or size change",
    (status) => {
      const { order, ledger } = setup();
      const s = at(mk(order, ledger, [{ skuId: "s1", qty: 4 }]), status);
      expect(cancelLines(order, [{ line: 0, qty: 4 }], ledger, ctx, [s]).ok).toBe(true);
      expect(changeSize(order, 0, "s3", ledger, ctx, [s]).ok).toBe(true);
    },
  );

  it("another order's open shipment does not hold this order's pieces", () => {
    const { order, ledger } = setup();
    const s = { ...mk(order, ledger, [{ skuId: "s1", qty: 4 }]), orderId: "o-other" };
    expect(cancelLines(order, [{ line: 0, qty: 4 }], ledger, ctx, [s]).ok).toBe(true);
    expect(changeSize(order, 0, "s3", ledger, ctx, [s]).ok).toBe(true);
  });

  it("changeSize refuses a line with even one held piece; the default (no shipments) still works", () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 1 }]);
    expect(err(changeSize(order, 0, "s3", ledger, ctx, [s]))).toBe("1 pieces of s1 are being packed for shipment SHP-000001; the size cannot change.");
    expect(changeSize(order, 0, "s3", ledger, ctx).ok).toBe(true);
    expect(cancelLines(order, [{ line: 0, qty: 4 }], ledger, ctx).ok).toBe(true);
  });

  it("changeSize on a missing line still says so, with shipments given", () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 1 }]);
    expect(err(changeSize(order, 9, "s3", ledger, ctx, [s]))).toBe("That line is not on the order.");
  });

  it("after the shipment ships, the shipped rule applies to cancel and size change", () => {
    const { order, ledger } = setup();
    const s = toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 2 }]));
    const r = doShip(order, ledger, s);
    expect(err(cancelLines(r.order, [{ line: 0, qty: 1 }], r.ledger, ctx, [r.s]))).toBe("A line that has been sent cannot be cancelled.");
    expect(err(changeSize(r.order, 0, "s3", r.ledger, ctx, [r.s]))).toBe("A line that has been sent cannot be changed.");
    // the other line is still free
    expect(cancelLines(r.order, [{ line: 1, qty: 2 }], r.ledger, ctx, [r.s]).ok).toBe(true);
  });
});

describe("edge: inputs are never mutated", () => {
  it("frozen order, lines, shipments and ledger survive every function", () => {
    const { order, ledger } = setup();
    const s0 = mk(order, ledger, [{ skuId: "s1", qty: 2 }]);
    const other = mk(order, ledger, [{ skuId: "s2", qty: 1 }], [s0]);
    const snap = JSON.stringify({ order, ledger, s0, other });
    deepFreeze(order);
    deepFreeze(ledger);
    deepFreeze(s0);
    deepFreeze(other);
    const lines = deepFreeze([{ skuId: "s1", qty: 1 }]);
    expect(() => {
      createShipment(order, lines, [s0, other], ledger, { ...ctx, id: "z", number: "SHP-000003" });
      pickList(order, lines, ledger);
      confirmPicked(s0, ctx);
      const picked = deepFreeze(at(s0, "picked"));
      packShipment(picked, order, ctx);
      const pk = deepFreeze(at(s0, "packed"));
      shipShipment(pk, order, ledger, ship, ctx);
      const ofd = deepFreeze(at(s0, "out-for-delivery", [{ at: AT, reason: "a" }, { at: AT, reason: "b" }]));
      outForDelivery(deepFreeze(at(s0, "shipped")), order, ctx);
      markDelivered(ofd, order, ctx);
      markUndelivered(ofd, "c", ctx);
      receiveRto(deepFreeze(at(s0, "rto-in-transit")), ctx);
      orderStatus(order, [s0, other]);
      cancelLines(order, [{ line: 0, qty: 1 }], ledger, ctx, [s0, other]);
      changeSize(order, 1, "s3", ledger, ctx, [s0]);
    }).not.toThrow();
    expect(JSON.stringify({ order, ledger, s0, other })).toBe(snap);
  });

  it("the third attempt does not share the attempts array with the input", () => {
    const { order, ledger } = setup();
    const s = at(mk(order, ledger, [{ skuId: "s1", qty: 1 }]), "out-for-delivery", [{ at: AT, reason: "a" }, { at: AT, reason: "b" }]);
    const r = ok(markUndelivered(s, "c", ctx));
    expect(r.patch.attempts).not.toBe(s.attempts);
    expect(s.attempts).toHaveLength(2);
    expect(r.patch.history).not.toBe(s.history);
  });
});

// E33.9, rule R17 of docs/bmad/epics/e33-incoming-shipments.md.
describe("edge: a lost parcel", () => {
  const UNDER_WAY: ShipmentStatus[] = ["shipped", "out-for-delivery", "undelivered", "rto-in-transit"];
  /** Four of s1 in two parcels of two, both shipped; s2 still reserved. */
  const twoParcels = () => {
    const { order, ledger } = setup();
    const a = doShip(order, ledger, toPacked(order, mk(order, ledger, [{ skuId: "s1", qty: 2 }])));
    const b = doShip(a.order, a.ledger, toPacked(a.order, mk(a.order, a.ledger, [{ skuId: "s1", qty: 2 }], [a.s])));
    return { a: a.s, b: b.s, order: b.order, ledger: b.ledger };
  };

  it("from every state under way it is lost with no movement, message or order change, and tracking and attempts are kept", () => {
    const { a } = twoParcels();
    const attempts = [{ at: AT, reason: "Nobody home" }];
    for (const status of UNDER_WAY) {
      const s = deepFreeze(at(a, status, attempts));
      const r = ok(markLost(s, "Courier cannot find it", ctx));
      expect(r.movements, status).toEqual([]);
      expect(r.messages, status).toEqual([]);
      expect(r.orderPatch, status).toBeUndefined();
      const after = { ...s, ...r.patch };
      expect(after, status).toMatchObject({ status: "lost", carrier: "Delhivery", trackingNo: "DLV123", shippedAt: "2026-12-11", attempts });
      expect(after.history, status).toHaveLength(s.history.length + 1);
      expect(after.history.at(-1), status).toMatchObject({ at: AT, by: "Neha" });
      expect(ShipmentSchema.safeParse(after).success, status).toBe(true);
    }
  });

  it("is refused in every other state, also with a good reason, and so is a second time", () => {
    const { a } = twoParcels();
    for (const status of SHIPMENT_STATUSES.filter((x) => !UNDER_WAY.includes(x))) expect(markLost(at(a, status), "gone", ctx).ok, status).toBe(false);
    const lost = apply(a, markLost(a, "gone", ctx));
    expect(markLost(lost, "gone again", ctx).ok).toBe(false);
  });

  it("needs a reason that is more than spaces, tabs and line breaks", () => {
    const { a } = twoParcels();
    for (const why of ["", "   ", "\n\t"]) expect(markLost(a, why, ctx).ok, JSON.stringify(why)).toBe(false);
  });

  it("does not wait for the policy's days: a parcel shipped today can be marked lost", () => {
    const { a } = twoParcels();
    expect(daysWithoutNews(a, "2026-12-11")).toBe(0);
    expect(markLost(a, "Courier van burnt down", ctx).ok).toBe(true);
  });

  it("nothing can happen to it afterwards", () => {
    const { a, order, ledger } = twoParcels();
    const lost = at(a, "lost");
    for (const r of [confirmPicked(lost, ctx), packShipment(lost, order, ctx), shipShipment(lost, order, ledger, ship, ctx), outForDelivery(lost, order, ctx), markDelivered(lost, order, ctx), markUndelivered(lost, "x", ctx), receiveRto(lost, ctx)])
      expect(r.ok).toBe(false);
  });

  it("one of two parcels lost: the other goes on, and the order stays Shipped, never Delivered", () => {
    const { a, b, order } = twoParcels();
    const sent = { lines: [order.lines[0]] };
    const lost = apply(a, markLost(a, "gone", ctx));
    expect(orderStatus(sent, [lost, b])).toBe("shipped");
    const out = apply(b, outForDelivery(b, order, ctx));
    const delivered = apply(out, markDelivered(out, order, ctx));
    expect(orderStatus(sent, [lost, delivered])).toBe("shipped");
    expect(orderStatus(sent, [lost, at(b, "lost")])).toBe("shipped");
    expect(orderStatus(sent, [at(a, "delivered"), delivered])).toBe("delivered");
    expect(orderStatus(order, [lost, delivered])).toBe("partly-shipped"); // s2 is still to be sent
  });

  it("its pieces cannot be sent again on the same order; the other line still can", () => {
    const { a, b, order, ledger } = twoParcels();
    const ships = [at(a, "lost"), b];
    expect(create(order, ledger, [{ skuId: "s1", qty: 1 }], ships).ok).toBe(false);
    expect(create(order, ledger, [{ skuId: "s2", qty: 2 }], ships).ok).toBe(true);
  });

  describe("days without news", () => {
    const tz = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = "Asia/Kolkata";
    });
    afterAll(() => {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    });
    const news = (...days: string[]) => ({ ...twoParcels().a, history: days.map((d) => ({ at: d, by: "Neha", text: "News" })) });

    it("counts from the last entry, over a year end, and starts again with new news", () => {
      expect(daysWithoutNews(news("2026-12-01T06:30:00.000Z", "2026-12-28T06:30:00.000Z"), "2027-01-07")).toBe(10);
      expect(daysWithoutNews(news("2026-12-28T06:30:00.000Z", "2027-01-06T06:30:00.000Z"), "2027-01-07")).toBe(1);
    });

    it("counts days in India, not 24 hours: news at 23:30 is one day old an hour later, news at 00:30 is not", () => {
      expect(daysWithoutNews(news("2026-12-10T18:00:00.000Z"), "2026-12-11")).toBe(1);
      expect(daysWithoutNews(news("2026-12-10T19:00:00.000Z"), "2026-12-11")).toBe(0);
    });

    it("has a number only while under way, and none for an old row without history", () => {
      const s = news("2026-12-01T06:30:00.000Z");
      for (const status of SHIPMENT_STATUSES) expect(daysWithoutNews(at(s, status), "2026-12-11"), status).toBe(UNDER_WAY.includes(status) ? 10 : undefined);
      expect(daysWithoutNews(news(), "2026-12-11")).toBeUndefined();
    });
  });
});
