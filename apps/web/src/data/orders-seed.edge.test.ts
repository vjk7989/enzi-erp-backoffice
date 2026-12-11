// S3.2.3 edge: the 24 seeded web orders and their reservation movements, replayed against the real seed ledger in date order
// (plan S3.2.3, ADR-032 + addenda, ADR-034 d1-2).
import { cancelLines, OrderSchema, orderStatus, reserve, WEB_LOCATION_ID, WEB_OWNER_ID, type Order } from "@enzi/domain/sales/order";
import { balances, MovementSchema, onHand, ONLINE_BUFFER, validateMovementBatch, type Movement, type NewMovement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import seed from "./seed/selling/orders.json";
import orderMoves from "./seed/selling/order-movements.json";
import opening from "./seed/stock/movements.json";
import receiptMoves from "./seed/stock/receipt-movements.json";
import styles from "./seed/stock/styles.json";
import transferMoves from "./seed/stock/transfer-movements.json";

const TODAY = "2026-12-11";
const WINDOW_START = "2026-11-20"; // three weeks before TODAY
const stamp = <T extends object>(r: T) => ({ ...r, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
const orders: Order[] = seed.map((o) => OrderSchema.parse(stamp(o)));
const base = [...opening, ...transferMoves, ...receiptMoves].map((m) => MovementSchema.parse(stamp(m)));
const moves = orderMoves.map((m) => MovementSchema.parse(stamp(m)));
const WEB = { locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID } as const;
const ready = (ledger: readonly Movement[], skuId: string) => onHand(ledger, { ...WEB, skuId, state: "ready" });
const sellable = (ledger: readonly Movement[], skuId: string) => Math.max(0, ready(ledger, skuId) - ONLINE_BUFFER);

const MEMBER_PRICE: Record<string, number> = { "pace-tee": 2299, "shift-hoodie": 3999, "flex-jogger": 2999 };
const styleOf = (skuId: string) => styles.find((s) => skuId.startsWith(`sku-${s.code}-`));
const SKUS = new Set(styles.flatMap((s) => s.colours.flatMap((c) => s.sizes.map((z) => `sku-${s.code}-${c.code}-${z}`.toLowerCase()))));
const isMember = (customerId: string) => Number(customerId.slice(4)) <= 28;
/** First two PIN digits per state (India Post circles). */
const PIN_PREFIX: Record<string, RegExp> = {
  MH: /^4[0-4]/,
  DL: /^11/,
  HR: /^1[23]/,
  KA: /^5[6-9]/,
  TG: /^5[0-3]/,
  TN: /^6[0-4]/,
  WB: /^7[0-4]/,
  RJ: /^3[0-4]/,
};
const total = (o: Order) => o.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
const strip = ({ id: _id, createdAt: _c, updatedAt: _u, ...rest }: Movement) => rest;

describe("orders seed: identity and dates", () => {
  it("has 24 orders, ids ord-seed-01..24 and numbers ENZ-100230..253 in the same order, all unique", () => {
    expect(orders).toHaveLength(24);
    orders.forEach((o, i) => {
      expect(o.id).toBe(`ord-seed-${String(i + 1).padStart(2, "0")}`);
      expect(o.number).toBe(`ENZ-${100230 + i}`);
    });
    expect(new Set(orders.map((o) => o.id)).size).toBe(24);
    expect(new Set(orders.map((o) => o.number)).size).toBe(24);
  });

  it("every order is a paid web order with a DEMO-PAY reference for its own number and no shipping charge", () => {
    for (const o of orders) {
      expect(o.channel).toBe("web");
      expect(o.shipping).toBe(0);
      expect(o.payment.gatewayRef).toBe(`DEMO-PAY-${o.number.slice(4)}`);
    }
  });

  it("paid dates sit in the three weeks before 2026-12-11, none today or in the future, and numbers follow the date", () => {
    for (const o of orders) {
      expect(Number.isNaN(Date.parse(o.payment.paidAt)), o.id).toBe(false);
      expect(o.payment.paidAt.slice(0, 10) >= WINDOW_START, o.id).toBe(true);
      expect(o.payment.paidAt.slice(0, 10) < TODAY, o.id).toBe(true);
    }
    const byDate = [...orders].sort((a, b) => a.payment.paidAt.localeCompare(b.payment.paidAt)).map((o) => o.number);
    expect(byDate).toEqual(orders.map((o) => o.number));
  });
});

describe("orders seed: customers, addresses, prices", () => {
  it("customers are cus-001..cus-040 only, and the ship-to phone matches the customer", () => {
    for (const o of orders) {
      expect(o.customerId).toMatch(/^cus-0(0[1-9]|[123]\d|40)$/);
      expect(o.shipTo.phone, o.id).toBe(`+9198000100${o.customerId.slice(-2)}`);
    }
  });

  it("one customer keeps the same name on every order", () => {
    const names = new Map<string, Set<string>>();
    for (const o of orders) names.set(o.customerId, (names.get(o.customerId) ?? new Set()).add(o.shipTo.name));
    for (const [id, set] of names) expect([...set], id).toHaveLength(1);
  });

  it("covers exactly MH, DL, HR, KA, TG, TN, WB and RJ with 6-digit PINs that belong to the state", () => {
    expect([...new Set(orders.map((o) => o.shipTo.stateCode))].sort()).toEqual(["DL", "HR", "KA", "MH", "RJ", "TG", "TN", "WB"]);
    for (const o of orders) {
      expect(o.shipTo.pin, o.id).toMatch(/^[1-9]\d{5}$/);
      expect(o.shipTo.pin, `${o.id} ${o.shipTo.stateCode}`).toMatch(PIN_PREFIX[o.shipTo.stateCode]);
    }
  });

  it("every SKU on every line exists in the style seed", () => {
    for (const o of orders) for (const l of o.lines) expect(SKUS.has(l.skuId), `${o.id} ${l.skuId}`).toBe(true);
  });

  it("members (cus-001..028) pay the member price on Pace Tee, Shift Hoodie and Flex Jogger; everything else is MRP", () => {
    for (const o of orders) {
      for (const l of o.lines) {
        const style = styleOf(l.skuId)!;
        const member = MEMBER_PRICE[style.code];
        const want = isMember(o.customerId) && member !== undefined ? member : style.mrp;
        expect(l.unitPrice, `${o.id} ${o.customerId} ${l.skuId}`).toBe(want);
      }
    }
  });

  it("a guest (cus-029..040) never gets a member price, and the seed does have guests buying member-priced styles", () => {
    const guestLines = orders.filter((o) => !isMember(o.customerId)).flatMap((o) => o.lines);
    expect(guestLines.length).toBeGreaterThan(0);
    for (const l of guestLines) {
      const member = MEMBER_PRICE[styleOf(l.skuId)!.code];
      if (member !== undefined) expect(l.unitPrice, l.skuId).not.toBe(member);
    }
    expect(guestLines.some((l) => MEMBER_PRICE[styleOf(l.skuId)!.code] !== undefined)).toBe(true);
  });

  it("the boundary customers cus-028 (member) and cus-029 (guest) are priced on the right side", () => {
    expect(isMember("cus-028")).toBe(true);
    expect(isMember("cus-029")).toBe(false);
    const o29 = orders.filter((o) => o.customerId === "cus-029");
    for (const l of o29.flatMap((o) => o.lines)) expect(l.unitPrice).toBe(styleOf(l.skuId)!.mrp);
  });

  it("amount paid + store credit = sum of qty x unit price; points are 0", () => {
    for (const o of orders) {
      expect(o.payment.points, o.id).toBe(0);
      expect(o.payment.amount + o.payment.storeCredit, o.id).toBe(total(o));
    }
  });
});

describe("orders seed: statuses", () => {
  const st = (s: string) => orders.filter((o) => orderStatus(o) === s);

  it("3 cancelled, 4 waiting, the other 17 reserved; nothing picked, shipped or returned", () => {
    expect(st("cancelled")).toHaveLength(3);
    expect(st("waiting")).toHaveLength(4);
    expect(st("reserved")).toHaveLength(17);
    for (const l of orders.flatMap((o) => o.lines)) {
      expect(l.shippedQty).toBe(0);
      expect(l.returnedQty).toBe(0);
    }
  });

  it("cancelled orders are fully cancelled with nothing reserved, on the order or in the ledger", () => {
    for (const o of st("cancelled")) {
      for (const l of o.lines) {
        expect(l.cancelledQty).toBe(l.qty);
        expect(l.reservedQty).toBe(0);
      }
      expect(onHand(moves.filter((m) => m.refId === o.id), { state: "reserved" }), o.id).toBe(0);
    }
  });

  it("waiting = 2 Pace Tee Ember XXL with none reserved + Shift Hoodie Ember XXL 3 -> 1 + Drift Crew Stone XXL 2 -> 1", () => {
    const shape = st("waiting")
      .flatMap((o) => o.lines.map((l) => `${l.skuId} ${l.qty}->${l.reservedQty}`))
      .sort();
    expect(shape).toEqual([
      "sku-drift-crew-stone-xxl 2->1",
      "sku-pace-tee-ember-xxl 1->0",
      "sku-pace-tee-ember-xxl 2->0",
      "sku-shift-hoodie-ember-xxl 3->1",
    ]);
  });

  it("reserved orders have every live piece reserved and none cancelled", () => {
    for (const o of st("reserved")) for (const l of o.lines) expect([l.reservedQty, l.cancelledQty], o.id).toEqual([l.qty, 0]);
  });
});

describe("order movements: shape", () => {
  it("every movement parses, has a unique id that does not clash with the stock seed, and ties to a seeded order", () => {
    const ids = new Set(orders.map((o) => o.id));
    const baseIds = new Set(base.map((m) => m.id));
    expect(new Set(moves.map((m) => m.id)).size).toBe(moves.length);
    for (const m of moves) {
      expect(baseIds.has(m.id), m.id).toBe(false);
      expect(ids.has(m.refId!), m.id).toBe(true);
    }
  });

  it("only reserve/release state changes at loc-bhiwandi, owner co-in, ref sales-order, unbinned", () => {
    for (const m of moves) {
      expect([m.kind, m.locationId, m.ownerId, m.refType, m.binId], m.id).toEqual(["state-change", "loc-bhiwandi", "co-in", "sales-order", undefined]);
      expect(["ready", "reserved"]).toContain(m.state);
    }
  });

  it("each order's movements sum to zero per SKU (state changes only move stock between states)", () => {
    for (const o of orders) {
      for (const l of o.lines) expect(onHand(moves.filter((m) => m.refId === o.id && m.skuId === l.skuId)), `${o.id} ${l.skuId}`).toBe(0);
    }
  });

  it("no movement is before its order was paid or in the future", () => {
    for (const m of moves) {
      const o = orders.find((x) => x.id === m.refId)!;
      expect(m.at >= o.payment.paidAt, m.id).toBe(true);
      expect(m.at.slice(0, 10) < TODAY, m.id).toBe(true);
    }
  });

  it("reserved stock per order line matches reservedQty, also for lines with no movement at all", () => {
    for (const o of orders) {
      for (const l of o.lines) {
        expect(onHand(moves.filter((m) => m.refId === o.id && m.skuId === l.skuId), { state: "reserved" }), `${o.id} ${l.skuId}`).toBe(l.reservedQty);
      }
    }
  });
});

describe("order movements: replayed with reserve() and cancelLines() against the seed ledger in date order", () => {
  type Ev = { at: string; kind: "place" | "cancel"; order: Order };
  const cancelAt = (o: Order) => moves.filter((m) => m.refId === o.id && m.state === "reserved" && m.qty < 0).map((m) => m.at).sort()[0];
  const events: Ev[] = [
    ...orders.map((o) => ({ at: o.payment.paidAt, kind: "place" as const, order: o })),
    ...orders.filter((o) => orderStatus(o) === "cancelled").map((o) => ({ at: cancelAt(o), kind: "cancel" as const, order: o })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  /** Runs the whole story once; returns what each step produced plus the stock it saw. */
  const replay = () => {
    const made: Movement[] = [];
    const state = new Map<string, Order["lines"]>();
    const steps: { ev: Ev; before: Movement[]; after: Movement[]; batch: NewMovement[] }[] = [];
    let n = 0;
    for (const ev of events) {
      // Opening balances are the starting stock whatever their date; transfers and receipts count from their date.
      const before = [...base.filter((m) => m.kind === "opening" || m.at <= ev.at), ...made];
      const ctx = { at: ev.at, by: "Web shop" };
      const fresh = ev.order.lines.map((l) => ({ ...l, reservedQty: 0, cancelledQty: 0 }));
      const step =
        ev.kind === "place"
          ? reserve({ id: ev.order.id, lines: fresh }, before, ctx)
          : cancelLines({ id: ev.order.id, lines: state.get(ev.order.id)! }, ev.order.lines.map((l, i) => ({ line: i, qty: l.qty })), before, ctx);
      if (!step.ok) throw new Error(`${ev.kind} ${ev.order.id}: ${step.error}`);
      expect(validateMovementBatch(before, step.movements), `${ev.kind} ${ev.order.id}`).toEqual([]);
      state.set(ev.order.id, step.patch.lines);
      const stamped = step.movements.map((m) => ({ ...m, id: `replay-${++n}`, createdAt: "t", updatedAt: "t" }));
      made.push(...stamped);
      steps.push({ ev, before, after: [...before, ...stamped], batch: step.movements });
    }
    return { made, state, steps };
  };
  const run = replay();

  it("produces exactly the seeded movements, in the same order", () => {
    expect(moves.map(strip)).toEqual(run.made.map(strip));
  });

  it("ends with the seeded line quantities on every order", () => {
    for (const o of orders) {
      expect(run.state.get(o.id)!.map((l) => [l.reservedQty, l.cancelledQty]), o.id).toEqual(o.lines.map((l) => [l.reservedQty, l.cancelledQty]));
    }
  });

  it("online sellable never drops below the buffer of 2 when an order reserves", () => {
    for (const { ev, after, batch } of run.steps.filter((s) => s.ev.kind === "place")) {
      for (const sku of new Set(batch.map((m) => m.skuId))) expect(ready(after, sku), `${ev.order.id} ${sku}`).toBeGreaterThanOrEqual(ONLINE_BUFFER);
    }
  });

  it("waiting lines really had too little sellable stock when the order was paid", () => {
    const waiting = run.steps.filter((s) => s.ev.kind === "place" && orderStatus(s.ev.order) === "waiting");
    expect(waiting).toHaveLength(4);
    for (const { ev, before } of waiting) {
      for (const l of ev.order.lines) {
        const had = sellable(before, l.skuId);
        expect(had, `${ev.order.id} ${l.skuId}`).toBeLessThan(l.qty);
        expect(had, `${ev.order.id} ${l.skuId}`).toBe(l.reservedQty);
      }
    }
  });

  it("the Pace Tee Ember XXL orders found nothing sellable online", () => {
    const pace = run.steps.filter((s) => s.ev.kind === "place" && s.ev.order.lines.some((l) => l.skuId === "sku-pace-tee-ember-xxl"));
    expect(pace).toHaveLength(2);
    for (const { before } of pace) expect(sellable(before, "sku-pace-tee-ember-xxl")).toBe(0);
  });
});

describe("the ledger after every order", () => {
  const all = [...base, ...moves];

  it("the order movements pass the batch guard on top of the stock seed", () => {
    expect(validateMovementBatch(base, moves)).toEqual([]);
  });

  it("has no negative balance anywhere", () => {
    expect(balances(all).filter((r) => r.negative)).toEqual([]);
  });

  it("Bhiwandi ready (co-in) is >= 0 for every SKU in the style seed", () => {
    for (const sku of SKUS) expect(ready(all, sku), sku).toBeGreaterThanOrEqual(0);
  });

  it("Bhiwandi reserved (co-in) equals the sum of reservedQty over open order lines, per SKU", () => {
    const want = new Map<string, number>();
    for (const l of orders.flatMap((o) => o.lines)) want.set(l.skuId, (want.get(l.skuId) ?? 0) + l.reservedQty);
    for (const [sku, qty] of want) expect(onHand(all, { ...WEB, skuId: sku, state: "reserved" }) - onHand(base, { ...WEB, skuId: sku, state: "reserved" }), sku).toBe(qty);
  });

  /** Running balance of every unbinned Bhiwandi co-in ready/reserved key an order touches; returns the first dip below zero. */
  const firstDip = (openingFirst: boolean) => {
    const touched = new Set(moves.map((m) => `${m.skuId}|${m.state}`));
    const run = new Map<string, number>();
    const when = (m: Movement) => (openingFirst && m.kind === "opening" ? "" : m.at);
    const timeline = [...base.map((m, i) => ({ m, i })), ...moves.map((m, i) => ({ m, i: base.length + i }))].sort(
      (a, b) => when(a.m).localeCompare(when(b.m)) || a.i - b.i,
    );
    for (const { m } of timeline) {
      if (m.locationId !== WEB_LOCATION_ID || m.ownerId !== WEB_OWNER_ID || m.binId) continue;
      const k = `${m.skuId}|${m.state}`;
      if (!touched.has(k)) continue;
      const q = Math.round(((run.get(k) ?? 0) + m.qty) * 1000) / 1000;
      run.set(k, q);
      if (q < 0) return `${k} = ${q} at ${m.at} (${m.id})`;
    }
    return undefined;
  };

  it("walking the ledger in date order (opening balances first), no ready or reserved balance an order touches goes below zero", () => {
    expect(firstDip(true)).toBeUndefined();
  });

  it("walking the ledger by the real movement dates, no order reserves stock before its opening balance is dated", () => {
    expect(firstDip(false)).toBeUndefined();
  });
});

describe("inputs are never mutated", () => {
  const freeze = <T>(x: T): T => {
    if (x && typeof x === "object") {
      Object.values(x).forEach(freeze);
      Object.freeze(x);
    }
    return x;
  };

  it("orderStatus, reserve and cancelLines leave frozen seed orders and ledger untouched", () => {
    const o = freeze(structuredClone(orders[12]));
    const ledger = freeze([...base, ...moves].map((m) => ({ ...m })));
    const copy = structuredClone(o);
    expect(() => orderStatus(o)).not.toThrow();
    const r = reserve(o, ledger, { at: "2026-12-10T00:00:00.000Z", by: "edge" });
    expect(r.ok).toBe(true);
    const c = cancelLines(o, [{ line: 0, qty: 1 }], ledger, { at: "2026-12-10T00:00:00.000Z", by: "edge" });
    expect(c.ok).toBe(true);
    expect(o).toEqual(copy);
  });
});
