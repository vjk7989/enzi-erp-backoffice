import { describe, expect, it } from "vitest";
import { onHand, type Movement, type NewMovement } from "../stock/ledger";
import { orderStatus, reserve } from "./order";
import {
  ShipmentSchema, confirmPicked, createShipment, markDelivered, markUndelivered, nextShipmentNumber, outForDelivery, packShipment, pickList, receiveRto, shipShipment, markLost, daysWithoutNews,
  type Shipment, type ShipmentStep,
} from "./shipment";

const AT = "2026-12-11T10:00:00.000Z";
const ctx = { at: AT, by: "Neha" };
let n = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-${++n}`, createdAt: AT, updatedAt: AT });
const stock = (skuId: string, qty: number, over: Partial<NewMovement> = {}): Movement =>
  stamp({ at: AT, skuId, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "opening", by: "sys", ...over });
const line = (skuId: string, qty: number, over = {}) => ({ skuId, qty, unitPrice: 999, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...over });
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error((r as never as { error: string }).error);
  return r as Extract<T, { ok: true }>;
};
const err = (r: { ok: boolean }) => (r as { ok: false; error: string }).error;

/** An order of 4 pieces of s1 and 2 of s2, reserved from a ledger with a bin. */
function setup() {
  let ledger: Movement[] = [stock("s1", 10, { binId: "B1" }), stock("s1", 3, { binId: "B2" }), stock("s2", 10)];
  const base = { id: "o1", number: "ENZ-100245", shipTo: { name: "A", line: "x", city: "Pune", stateCode: "MH", pin: "411001" }, lines: [line("s1", 4), line("s2", 2)] };
  const r = ok(reserve(base, ledger, ctx));
  ledger = [...ledger, ...r.movements.map(stamp)];
  return { order: { ...base, lines: r.patch.lines }, ledger };
}
const mk = (o: ReturnType<typeof setup>["order"], ledger: Movement[], lines: { skuId: string; qty: number }[], shipments: Shipment[] = [], id = "sh1") =>
  ok(createShipment(o, lines, shipments, ledger, { ...ctx, id, number: "SHP-000001" }));
const apply = (s: Shipment, r: ShipmentStep): Shipment => ({ ...s, ...ok(r).patch });
const packed = (o: ReturnType<typeof setup>["order"], s: Shipment) => apply(apply(s, confirmPicked(s, ctx)), packShipment(apply(s, confirmPicked(s, ctx)), o, ctx));
const ship = { carrier: "Delhivery", trackingNo: "DLV123", shippedAt: "2026-12-11" };

describe("createShipment", () => {
  it("allows a partial shipment and builds a valid record", () => {
    const { order, ledger } = setup();
    const r = mk(order, ledger, [{ skuId: "s1", qty: 2 }]);
    expect(ShipmentSchema.safeParse(r.shipment).success).toBe(true);
    expect(r.shipment.status).toBe("pick");
    expect(r.pickList).toEqual([{ skuId: "s1", binId: "B1", qty: 2 }]);
  });

  it("refuses more than reserved, and what another open shipment already holds", () => {
    const { order, ledger } = setup();
    expect(err(createShipment(order, [{ skuId: "s1", qty: 5 }], [], ledger, { ...ctx, id: "x", number: "SHP-000001" }))).toMatch(/Only 4/);
    const first = mk(order, ledger, [{ skuId: "s1", qty: 3 }]).shipment;
    expect(err(createShipment(order, [{ skuId: "s1", qty: 2 }], [first], ledger, { ...ctx, id: "y", number: "SHP-000002" }))).toMatch(/Only 1/);
  });

  it("refuses empty, unknown, duplicate and fractional lines", () => {
    const { order, ledger } = setup();
    const go = (l: { skuId: string; qty: number }[]) => err(createShipment(order, l, [], ledger, { ...ctx, id: "x", number: "SHP-000001" }));
    expect(go([])).toBeTruthy();
    expect(go([{ skuId: "zz", qty: 1 }])).toMatch(/not on the order/);
    expect(go([{ skuId: "s1", qty: 1 }, { skuId: "s1", qty: 1 }])).toMatch(/twice/);
    expect(go([{ skuId: "s1", qty: 1.5 }])).toMatch(/whole number/);
  });
});

describe("pickList", () => {
  it("lists the bins where the reserved pieces are now, unbinned first then bin code", () => {
    const { order, ledger } = setup();
    expect(pickList(order, [{ skuId: "s1", qty: 4 }], ledger)).toEqual([{ skuId: "s1", binId: "B1", qty: 4 }]);
    expect(pickList(order, [{ skuId: "s2", qty: 2 }], ledger)).toEqual([{ skuId: "s2", qty: 2 }]);
  });

  it("is null when the reservation holds fewer pieces", () => {
    const { order, ledger } = setup();
    expect(pickList(order, [{ skuId: "s1", qty: 9 }], ledger)).toBeNull();
  });
});

describe("transitions", () => {
  it("runs pick, picked, packed with an invoice source, shipped", () => {
    const { order, ledger } = setup();
    let s = mk(order, ledger, [{ skuId: "s1", qty: 2 }]).shipment;
    s = apply(s, confirmPicked(s, ctx));
    expect(s.status).toBe("picked");
    const p = ok(packShipment(s, order, ctx));
    expect(p.invoiceSource).toMatchObject({ shipmentId: "sh1", orderNumber: "ENZ-100245", stateCode: "MH", lines: [{ skuId: "s1", qty: 2, unitPrice: 999 }] });
    s = { ...s, ...p.patch };
    const sh = ok(shipShipment(s, order, ledger, ship, ctx));
    expect(sh.patch).toMatchObject({ status: "shipped", carrier: "Delhivery", trackingNo: "DLV123", shippedAt: "2026-12-11" });
    expect(sh.messages).toEqual([{ event: "shipped", ctx: expect.objectContaining({ carrier: "Delhivery", trackingNo: "DLV123", orderNumber: "ENZ-100245" }) }]);
  });

  it("refuses steps out of order", () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 1 }]).shipment;
    expect(err(packShipment(s, order, ctx))).toBeTruthy();
    expect(err(shipShipment(s, order, ledger, ship, ctx))).toBeTruthy();
    expect(err(outForDelivery(s, order, ctx))).toBeTruthy();
    expect(err(markDelivered(s, order, ctx))).toBeTruthy();
    expect(err(markUndelivered(s, "no one home", ctx))).toBeTruthy();
    expect(err(receiveRto(s, ctx))).toBeTruthy();
    const picked = apply(s, confirmPicked(s, ctx));
    expect(err(confirmPicked(picked, ctx))).toBeTruthy();
  });

  it("needs carrier, tracking number and a date to ship", () => {
    const { order, ledger } = setup();
    const s = packed(order, mk(order, ledger, [{ skuId: "s1", qty: 1 }]).shipment);
    expect(err(shipShipment(s, order, ledger, { ...ship, carrier: " " }, ctx))).toMatch(/carrier/);
    expect(err(shipShipment(s, order, ledger, { ...ship, trackingNo: "" }, ctx))).toMatch(/tracking/);
    expect(err(shipShipment(s, order, ledger, { ...ship, shippedAt: "12/12" }, ctx))).toMatch(/date/);
  });

  it("writes sale movements out of reserved, from the bins, and the guard accepts them", () => {
    const { order, ledger } = setup();
    const s = packed(order, mk(order, ledger, [{ skuId: "s1", qty: 4 }]).shipment);
    const r = ok(shipShipment(s, order, ledger, ship, ctx));
    expect(r.movements).toHaveLength(1);
    expect(r.movements[0]).toMatchObject({ kind: "sale", state: "reserved", qty: -4, binId: "B1", ownerId: "co-in", locationId: "loc-bhiwandi" });
    const after = [...ledger, ...r.movements.map(stamp)];
    expect(onHand(after, { skuId: "s1", state: "reserved" })).toBe(0);
  });

  it("is refused by the guard when the reserved stock is gone", () => {
    const { order, ledger } = setup();
    const s = packed(order, mk(order, ledger, [{ skuId: "s1", qty: 4 }]).shipment);
    const gone = ledger.filter((m) => !(m.state === "reserved" && m.skuId === "s1"));
    expect(err(shipShipment(s, order, gone, ship, ctx))).toBeTruthy();
  });

  it("follows shipped with out-for-delivery and delivered messages", () => {
    const { order, ledger } = setup();
    let s = packed(order, mk(order, ledger, [{ skuId: "s1", qty: 1 }]).shipment);
    s = apply(s, shipShipment(s, order, ledger, ship, ctx));
    const o = ok(outForDelivery(s, order, ctx));
    expect(o.messages.map((m) => m.event)).toEqual(["out-for-delivery"]);
    s = { ...s, ...o.patch };
    const d = ok(markDelivered(s, order, ctx));
    expect(d.patch.status).toBe("delivered");
    expect(d.messages.map((m) => m.event)).toEqual(["delivered"]);
  });

  it("sends the parcel back after 3 failed attempts", () => {
    const { order, ledger } = setup();
    let s = packed(order, mk(order, ledger, [{ skuId: "s1", qty: 1 }]).shipment);
    s = apply(s, shipShipment(s, order, ledger, ship, ctx));
    expect(err(markUndelivered(apply(s, outForDelivery(s, order, ctx)), " ", ctx))).toMatch(/why/);
    for (const i of [1, 2, 3]) {
      s = apply(s, outForDelivery(s, order, ctx));
      s = apply(s, markUndelivered(s, `reason ${i}`, ctx));
      expect(s.attempts).toHaveLength(i);
      expect(s.status).toBe(i < 3 ? "undelivered" : "rto-in-transit");
    }
    expect(err(outForDelivery(s, order, ctx))).toBeTruthy();
    expect(apply(s, receiveRto(s, ctx)).status).toBe("rto-received");
  });
});

describe("order patch and status", () => {
  it("moves shipped pieces onto the lines and the status follows", () => {
    const { order, ledger } = setup();
    let s = mk(order, ledger, [{ skuId: "s1", qty: 4 }]).shipment;
    expect(orderStatus(order, [s])).toBe("reserved");
    s = apply(s, confirmPicked(s, ctx));
    expect(orderStatus(order, [s])).toBe("picked");
    s = apply(s, packShipment(s, order, ctx));
    expect(orderStatus(order, [s])).toBe("packed");
    const r = ok(shipShipment(s, order, ledger, ship, ctx));
    expect(r.orderPatch!.lines[0]).toMatchObject({ shippedQty: 4, reservedQty: 0 });
    expect(orderStatus(r.orderPatch!, [{ status: "shipped" }])).toBe("partly-shipped");
  });

  it("is shipped when all is sent and delivered when every shipment is delivered", () => {
    const { order, ledger } = setup();
    const sent = { lines: order.lines.map((l) => ({ ...l, shippedQty: l.qty, reservedQty: 0 })) };
    expect(orderStatus(sent, [{ status: "shipped" }])).toBe("shipped");
    expect(orderStatus(sent, [{ status: "delivered" }, { status: "out-for-delivery" }])).toBe("shipped");
    expect(orderStatus(sent, [{ status: "delivered" }, { status: "delivered" }])).toBe("delivered");
    expect(ledger.length).toBeGreaterThan(0);
  });

  it("stops cancelling or resizing a shipped line", async () => {
    const { cancelLines, changeSize } = await import("./order");
    const { order, ledger } = setup();
    const s = packed(order, mk(order, ledger, [{ skuId: "s1", qty: 2 }]).shipment);
    const o = { ...order, lines: ok(shipShipment(s, order, ledger, ship, ctx)).orderPatch!.lines };
    expect(cancelLines(o, [{ line: 0, qty: 1 }], ledger, ctx).ok).toBe(false);
    expect(changeSize(o, 0, "s9", ledger, ctx).ok).toBe(false);
  });
});

it("numbers shipments after the highest issued", () => {
  expect(nextShipmentNumber([])).toBe("SHP-000001");
  expect(nextShipmentNumber(["SHP-000001", "SHP-000007", "junk"])).toBe("SHP-000008");
});

it("never mutates its inputs", () => {
  const { order, ledger } = setup();
  const s0 = mk(order, ledger, [{ skuId: "s1", qty: 2 }]).shipment;
  const s = packed(order, s0);
  const snap = JSON.stringify([order, ledger, s]);
  shipShipment(s, order, ledger, ship, ctx);
  markUndelivered({ ...s, status: "out-for-delivery" }, "x", ctx);
  createShipment(order, [{ skuId: "s2", qty: 1 }], [s], ledger, { ...ctx, id: "z", number: "SHP-000002" });
  expect(JSON.stringify([order, ledger, s])).toBe(snap);
});

describe("cancel and change size with open shipments", () => {
  it("lets only the free part be cancelled while a shipment is packed", async () => {
    const { cancelLines } = await import("./order");
    const { order, ledger } = setup();
    const s = packed(order, mk(order, ledger, [{ skuId: "s1", qty: 3 }]).shipment);
    const r = cancelLines(order, [{ line: 0, qty: 2 }], ledger, ctx, [s]);
    expect(err(r)).toMatch(/3 pieces of s1 are being packed for shipment SHP-000001/);
    expect(ok(cancelLines(order, [{ line: 0, qty: 1 }], ledger, ctx, [s])).patch.lines[0].cancelledQty).toBe(1);
  });

  it("refuses a size change of a line held by an open shipment", async () => {
    const { changeSize } = await import("./order");
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 4 }]).shipment;
    expect(err(changeSize(order, 0, "s9", ledger, ctx, [s]))).toMatch(/being packed for shipment SHP-000001/);
  });

  it("applies the shipped rule once the shipment has shipped", async () => {
    const { cancelLines } = await import("./order");
    const { order, ledger } = setup();
    let s = packed(order, mk(order, ledger, [{ skuId: "s1", qty: 4 }]).shipment);
    const r = ok(shipShipment(s, order, ledger, ship, ctx));
    s = { ...s, ...r.patch };
    expect(err(cancelLines({ ...order, lines: r.orderPatch!.lines }, [{ line: 0, qty: 1 }], ledger, ctx, [s]))).toMatch(/sent/);
  });
});

describe("pick list own bins and shipped date", () => {
  it("takes this order's own bins, not the bin of another order's reservation", () => {
    let ledger: Movement[] = [stock("s1", 3, { binId: "B1" }), stock("s1", 3, { binId: "B2" })];
    const a = ok(reserve({ id: "oA", lines: [line("s1", 3)] }, ledger, ctx));
    ledger = [...ledger, ...a.movements.map(stamp)];
    const b = ok(reserve({ id: "oB", lines: [line("s1", 1)] }, ledger, ctx));
    ledger = [...ledger, ...b.movements.map(stamp)];
    expect(pickList({ id: "oB" }, [{ skuId: "s1", qty: 1 }], ledger)).toEqual([{ skuId: "s1", binId: "B2", qty: 1 }]);
  });

  it("falls back to other reserved bins only when its own bin no longer holds the pieces", () => {
    const { order, ledger } = setup();
    const moved = [...ledger, stock("s1", -4, { binId: "B1", state: "reserved", kind: "bin-move", refType: "x" }), stock("s1", 4, { binId: "B2", state: "reserved", kind: "bin-move", refType: "x" })];
    expect(pickList(order, [{ skuId: "s1", qty: 4 }], moved)).toEqual([{ skuId: "s1", binId: "B2", qty: 4 }]);
  });

  it("refuses an impossible or future shipped date", () => {
    const { order, ledger } = setup();
    const s = packed(order, mk(order, ledger, [{ skuId: "s1", qty: 1 }]).shipment);
    expect(err(shipShipment(s, order, ledger, { ...ship, shippedAt: "2026-13-45" }, ctx))).toMatch(/Pick the shipping date/);
    expect(err(shipShipment(s, order, ledger, { ...ship, shippedAt: "2026-02-30" }, ctx))).toMatch(/Pick the shipping date/);
    expect(err(shipShipment(s, order, ledger, { ...ship, shippedAt: "2099-01-01" }, ctx))).toMatch(/after today/);
    expect(ok(shipShipment(s, order, ledger, { ...ship, shippedAt: "2026-12-11" }, ctx)).patch.shippedAt).toBe("2026-12-11");
  });
});

describe("lost parcel", () => {
  const sent = () => {
    const { order, ledger } = setup();
    const s = mk(order, ledger, [{ skuId: "s1", qty: 2 }]).shipment;
    return { order, s: apply(packed(order, s), shipShipment(packed(order, s), order, ledger, ship, ctx)) };
  };

  it("is marked from shipped with a reason, with no movement or message", () => {
    const { s } = sent();
    const r = ok(markLost(s, " Courier cannot find it ", ctx));
    expect(r).toMatchObject({ movements: [], messages: [], patch: { status: "lost" } });
    expect(r.patch.history?.at(-1)?.text).toBe("Lost by the courier: Courier cannot find it");
    expect(err(markLost(s, " ", ctx))).toBe("Say why the parcel is lost.");
  });

  it("is refused before shipping, after delivery and once back", () => {
    const { s } = sent();
    for (const status of ["pick", "picked", "packed", "delivered", "rto-received", "lost"] as const) expect(markLost({ ...s, status }, "gone", ctx).ok).toBe(false);
  });

  it("counts days without news only while under way", () => {
    const { s } = sent();
    expect(daysWithoutNews(s, "2026-12-23")).toBe(12);
    expect(daysWithoutNews({ ...s, status: "delivered" }, "2026-12-23")).toBeUndefined();
  });
});
