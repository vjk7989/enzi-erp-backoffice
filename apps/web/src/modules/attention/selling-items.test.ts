import type { Order } from "@enzi/domain/sales/order";
import type { Review } from "@enzi/domain/sales/review";
import type { Shipment } from "@enzi/domain/sales/shipment";
import { describe, expect, it } from "vitest";

import orderSeed from "@/src/data/seed/selling/orders.json";
import shippedOrderSeed from "@/src/data/seed/selling/orders-shipped.json";
import reviewSeed from "@/src/data/seed/selling/reviews.json";
import sessionSeed from "@/src/data/seed/selling/till-sessions.json";
import shipmentSeed from "@/src/data/seed/selling/shipments.json";
import type { SessionRow } from "../selling/till/data";
import { buildAttention, itemsFor, type Attention, type AttentionData, type Person } from "./engine";

const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const auditor: Person = { id: "u-au", name: "Anil", role: "auditor" };
const wh: Person = { id: "u-w", name: "Rajesh", role: "warehouse" };
const wh2: Person = { id: "u-w2", name: "Second", role: "warehouse" };
const sup: Person = { id: "u-s", name: "Neha", role: "support" };
const fin: Person = { id: "u-fin", name: "Farah", role: "finance" };
const users = [founder, auditor, wh, wh2, sup, fin];

const base = (over: Partial<AttentionData>): AttentionData => ({
  pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users,
  supplierName: () => "s", materialName: () => "m", locationName: (id) => (id === "loc-store-khan" ? "Khan Market" : id),
  customerName: () => "Asha Rao", ...over,
});
const build = (over: Partial<AttentionData>, today: string, user: Person = founder) => buildAttention(base(over), user, today);
const kind = (items: Attention[], k: string) => items.filter((i) => i.kind === k);

const order = (paidAt: string, line: Partial<Order["lines"][number]> = {}): Order =>
  ({ id: "o1", number: "ENZ-100001", customerId: "c1", payment: { paidAt, amount: 2499 }, lines: [{ skuId: "s", qty: 1, unitPrice: 2499, reservedQty: 1, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...line }] }) as Order;
const shipment = (status: string, attempts: string[], over: Partial<Shipment> = {}): Shipment =>
  ({ id: "sh1", number: "SHP-000001", orderId: "o1", status, attempts: attempts.map((at) => ({ at, reason: "Nobody home" })), ...over }) as Shipment;
const review = (rating: number, over: Partial<Review> = {}): Review => ({ id: "r1", customerId: "c1", rating, text: "Too tight", at: "2026-12-10", ...over }) as Review;
const session = (over: Partial<SessionRow> = {}): SessionRow => ({
  id: "ses1", storeId: "loc-store-khan", status: "closed", closedAt: "2026-12-10T15:30:00.000Z",
  counted: { cash: 1800, card: 0, upi: 0, "store-credit": 0, points: 0 }, expected: { cash: 2000, card: 0, upi: 0, "store-credit": 0, points: 0 }, ...over,
}) as SessionRow;

describe("shipment-late", () => {
  it("is raised once the SLA has passed, for the first warehouse user, due paidAt + 2 days, linked to the order", () => {
    const [i] = kind(build({ orders: [order("2026-12-08T10:00:00.000Z")] }, "2026-12-10"), "shipment-late");
    expect(i).toMatchObject({ ownerId: wh.id, dueAt: "2026-12-10", recordHref: "/selling/orders/view?id=o1" });
    expect(i.title).toContain("ENZ-100001");
    expect(i.title).toContain("₹2,499");
  });
  it("waits until the SLA has passed", () => {
    expect(kind(build({ orders: [order("2026-12-09T10:00:00.000Z")] }, "2026-12-10"), "shipment-late")).toHaveLength(0);
  });
  it("clears when everything reserved is shipped or the order is cancelled", () => {
    expect(kind(build({ orders: [order("2026-12-01", { reservedQty: 0, shippedQty: 1 })] }, "2026-12-10"), "shipment-late")).toHaveLength(0);
    expect(kind(build({ orders: [order("2026-12-01", { reservedQty: 0, cancelledQty: 1 })] }, "2026-12-10"), "shipment-late")).toHaveLength(0);
  });
  it("a line still waiting for stock (nothing reserved) is not late", () => {
    expect(kind(build({ orders: [order("2026-12-01", { reservedQty: 0 })] }, "2026-12-10"), "shipment-late")).toHaveLength(0);
  });
  it("due date crosses a month end", () => {
    const [i] = kind(build({ orders: [order("2026-12-30T10:00:00.000Z")] }, "2027-01-05"), "shipment-late");
    expect(i.dueAt).toBe("2027-01-01");
  });
  it("falls back to the founder when there is no warehouse user", () => {
    const [i] = kind(build({ orders: [order("2026-12-01")], users: [founder, sup] }, "2026-12-10"), "shipment-late");
    expect(i.ownerId).toBe(founder.id);
  });
});

describe("delivery-failed", () => {
  it("undelivered: support, next day after the last attempt, links to the shipment", () => {
    const [i] = kind(build({ orders: [order("2026-12-01")], shipments: [shipment("undelivered", ["2026-12-05T12:00:00.000Z"])] }, "2026-12-10"), "delivery-failed");
    expect(i).toMatchObject({ ownerId: sup.id, dueAt: "2026-12-06", recordHref: "/selling/shipments/view?id=sh1", severity: "warning" });
    expect(i.title).toContain("SHP-000001");
    expect(i.title).toContain("ENZ-100001");
  });
  it("rto-in-transit is raised, and the deadline crosses a month end", () => {
    const [i] = kind(build({ shipments: [shipment("rto-in-transit", ["2026-11-30T12:00:00.000Z"])] }, "2026-12-10"), "delivery-failed");
    expect(i.dueAt).toBe("2026-12-01");
    expect(i.severity).toBe("critical");
  });
  it("other statuses raise nothing", () => {
    for (const s of ["shipped", "out-for-delivery", "delivered", "rto-received"]) expect(kind(build({ shipments: [shipment(s, ["2026-12-05"])] }, "2026-12-10"), "delivery-failed")).toHaveLength(0);
  });
  it("falls back to the founder when there is no support user", () => {
    expect(kind(build({ shipments: [shipment("undelivered", ["2026-12-05"])], users: [founder, wh] }, "2026-12-10"), "delivery-failed")[0].ownerId).toBe(founder.id);
  });
});

describe("review-negative", () => {
  it("a 1 or 2 star unhandled review goes to support, due the next day, linked to the customer", () => {
    const [i] = kind(build({ reviews: [review(2, { at: "2026-12-31" })] }, "2027-01-02"), "review-negative");
    expect(i).toMatchObject({ ownerId: sup.id, dueAt: "2027-01-01", recordHref: "/selling/customers/view?id=c1" });
    expect(i.title).toContain("Asha Rao");
  });
  it("3 stars and above, or a handled review, raise nothing", () => {
    expect(kind(build({ reviews: [review(3), review(5, { id: "r2" })] }, "2026-12-10"), "review-negative")).toHaveLength(0);
    expect(kind(build({ reviews: [review(1, { handled: { by: "x", at: "2026-12-10", note: "called" } })] }, "2026-12-10"), "review-negative")).toHaveLength(0);
  });
  it("falls back to the founder when there is no support user", () => {
    expect(kind(build({ reviews: [review(1)], users: [founder] }, "2026-12-10"), "review-negative")[0].ownerId).toBe(founder.id);
  });
});

describe("till-difference", () => {
  it("a closed session with a difference goes to finance, due the day after closing, linked to the session", () => {
    const [i] = kind(build({ sessions: [session()] }, "2026-12-11"), "till-difference");
    expect(i).toMatchObject({ ownerId: fin.id, dueAt: "2026-12-11", recordHref: "/selling/till-sessions/view?id=ses1" });
    expect(i.title).toContain("Khan Market");
    expect(i.title).toContain("₹200 short");
  });
  it("an over count says over, and the deadline crosses a month end", () => {
    const [i] = kind(build({ sessions: [session({ closedAt: "2026-12-31T15:30:00.000Z", counted: { cash: 2100, card: 0, upi: 0, "store-credit": 0, points: 0 } })] }, "2027-01-02"), "till-difference");
    expect(i.dueAt).toBe("2027-01-01");
    expect(i.title).toContain("₹100 over");
  });
  it("differences that net to zero name the methods", () => {
    const [i] = kind(build({ sessions: [session({ counted: { cash: 1800, card: 200, upi: 0, "store-credit": 0, points: 0 } })] }, "2026-12-11"), "till-difference");
    expect(i.title).toBe("Methods don't match at Khan Market (cash −₹200, card +₹200)");
  });
  it("an inactive owner is skipped, then the founder, then anyone active", () => {
    const off = (p: Person) => ({ ...p, status: "inactive" }) as Person;
    const on = (p: Person) => ({ ...p, status: "active" }) as Person;
    const owner = (u: Person[]) => kind(build({ sessions: [session()], users: u }, "2026-12-11"), "till-difference")[0].ownerId;
    expect(owner([on(founder), off(fin), on({ ...fin, id: "u-fin2" })])).toBe("u-fin2");
    expect(owner([off(founder), on({ ...founder, id: "u-f2" }), off(fin)])).toBe("u-f2");
    expect(owner([off(founder), on(wh)])).toBe(wh.id);
  });
  it("a timestamp counts on its local day", () => {
    const [i] = kind(build({ sessions: [session({ closedAt: new Date(2026, 11, 31, 23, 30).toISOString() })] }, "2027-01-02"), "till-difference");
    expect(i.dueAt).toBe("2027-01-01");
  });
  it("clears once reviewed; open sessions and exact counts raise nothing", () => {
    expect(kind(build({ sessions: [session({ status: "reviewed" }), session({ id: "s2", status: "open", counted: undefined, expected: undefined }), session({ id: "s3", counted: { cash: 2000, card: 0, upi: 0, "store-credit": 0, points: 0 } })] }, "2026-12-11"), "till-difference")).toHaveLength(0);
  });
  it("falls back to the founder when there is no finance user", () => {
    expect(kind(build({ sessions: [session()], users: [founder] }, "2026-12-11"), "till-difference")[0].ownerId).toBe(founder.id);
  });
});

describe("visibility", () => {
  const data = { orders: [order("2026-12-01")], shipments: [shipment("undelivered", ["2026-12-05"])], reviews: [review(1)], sessions: [session()] };
  const kinds = (u: Person) => itemsFor(build(data, "2026-12-11", u), u).map((i) => i.kind).sort();
  it("each role sees only its own kind; the founder and auditor see all four", () => {
    expect(kinds(wh)).toEqual(["shipment-late"]);
    expect(kinds(wh2)).toEqual([]);
    expect(kinds(sup)).toEqual(["delivery-failed", "review-negative"]);
    expect(kinds(fin)).toEqual(["till-difference"]);
    expect(kinds(founder)).toEqual(["delivery-failed", "review-negative", "shipment-late", "till-difference"]);
    expect(kinds(auditor)).toEqual(kinds(founder));
  });
});

describe("the seed, on 10 Dec 2026", () => {
  const items = build(
    {
      orders: [...orderSeed, ...shippedOrderSeed] as never,
      shipments: shipmentSeed as never,
      reviews: reviewSeed as never,
      sessions: sessionSeed as never,
    },
    "2026-12-10",
  );
  it("has the failed deliveries: two coming back and two missed", () => {
    expect(kind(items, "delivery-failed").map((i) => i.ref).sort()).toEqual(["SHP-000005", "SHP-000006", "SHP-000007", "SHP-000008"]);
  });
  it("has the 2 negative reviews", () => {
    expect(kind(items, "review-negative")).toHaveLength(2);
  });
  it("has the Khan Market till difference", () => {
    const t = kind(items, "till-difference");
    expect(t).toHaveLength(1);
    expect(t[0].title).toContain("Khan Market");
    expect(t[0].title).toContain("₹200 short");
  });
  it("lists the paid orders with reserved pieces unshipped for 2+ days", () => {
    const late = kind(items, "shipment-late");
    expect(late.length).toBeGreaterThan(0);
    for (const i of late) expect(i.dueAt <= "2026-12-10").toBe(true);
    expect(late.map((i) => i.ref)).not.toContain("ENZ-100254");
  });
});

describe("parcel-no-news", () => {
  const quiet = (status: string) => shipment(status, [], { history: [{ at: "2026-12-05T12:00:00.000Z", by: "A", text: "Shipped" }] });
  it("is raised for support from the policy's day on, and not once the parcel is lost", () => {
    expect(kind(build({ shipments: [quiet("shipped")] }, "2026-12-14"), "parcel-no-news")).toHaveLength(0);
    const [i] = kind(build({ shipments: [quiet("shipped")] }, "2026-12-17"), "parcel-no-news");
    expect(i).toMatchObject({ ownerId: sup.id, dueAt: "2026-12-15" });
    expect(i.title).toContain("No news for 12 days: ask the courier");
    expect(kind(build({ shipments: [quiet("lost")] }, "2026-12-17"), "parcel-no-news")).toHaveLength(0);
  });
});
