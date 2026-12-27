import { ATTENTION_KINDS } from "@enzi/domain/activity";
import type { Order } from "@enzi/domain/sales/order";
import type { Review } from "@enzi/domain/sales/review";
import type { Shipment } from "@enzi/domain/sales/shipment";
import { TENDER_METHODS, type TenderMethod } from "@enzi/domain/sales/till";
import { describe, expect, it } from "vitest";

import orderSeed from "@/src/data/seed/selling/orders.json";
import shippedOrderSeed from "@/src/data/seed/selling/orders-shipped.json";
import reviewSeed from "@/src/data/seed/selling/reviews.json";
import sessionSeed from "@/src/data/seed/selling/till-sessions.json";
import shipmentSeed from "@/src/data/seed/selling/shipments.json";
import userSeed from "@/src/data/seed/users.json";
import type { SessionRow } from "../selling/till/data";
import { buildAttention, itemsFor, type Attention, type AttentionData, type Person } from "./engine";
import { sellingItems } from "./selling-items";

/** Local calendar date of a Date, as the app's "today" string. */
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** An ISO timestamp for a local wall-clock time (month is 1-based), so tests hold in any time zone. */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const auditor: Person = { id: "u-au", name: "Anil", role: "auditor" };
const wh: Person = { id: "u-w", name: "Rajesh", role: "warehouse" };
const wh2: Person = { id: "u-w2", name: "Second", role: "warehouse" };
const sup: Person = { id: "u-s", name: "Neha", role: "support" };
const fin: Person = { id: "u-fin", name: "Farah", role: "finance" };
const fin2: Person = { id: "u-fin2", name: "Second finance", role: "finance" };
const store: Person = { id: "u-st", name: "Priya", role: "store", locationId: "loc-store-khan" };
const users = [founder, auditor, wh, wh2, sup, fin, store];
const inactive = (p: Person) => ({ ...p, status: "inactive" }) as Person;
const active = (p: Person) => ({ ...p, status: "active" }) as Person;

const base = (over: Partial<AttentionData>): AttentionData => ({
  pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users,
  supplierName: () => "s", materialName: () => "m", locationName: (id) => (id === "loc-store-khan" ? "Khan Market" : id),
  customerName: () => "Asha Rao", ...over,
});
const selling = (over: Partial<AttentionData>, today: string) => sellingItems(base(over), today);
const kind = (items: Attention[], k: string) => items.filter((i) => i.kind === k);

type Line = Order["lines"][number];
const line = (over: Partial<Line> = {}): Line => ({ skuId: "s", qty: 1, unitPrice: 2499, reservedQty: 1, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...over }) as Line;
const order = (paidAt: string, lines: Partial<Line>[] = [{}], id = "o1"): Order =>
  ({ id, number: `ENZ-${id === "o1" ? "100001" : "100002"}`, customerId: "c1", payment: { paidAt, amount: 2499 }, lines: lines.map(line) }) as Order;
const shipment = (status: string, attempts: string[], over: Partial<Shipment> = {}): Shipment =>
  ({ id: "sh1", number: "SHP-000001", orderId: "o1", status, attempts: attempts.map((a, i) => ({ at: a, reason: `Reason ${i + 1}` })), ...over }) as Shipment;
const review = (rating: number, over: Partial<Review> = {}): Review => ({ id: "r1", customerId: "c1", rating, text: "Too tight", at: "2026-12-10", ...over }) as Review;
type Amounts = Record<TenderMethod, number>;
const zeroAmounts = Object.fromEntries(TENDER_METHODS.map((m) => [m, 0])) as Amounts;
const session = (diff: Partial<Amounts>, over: Partial<SessionRow> = {}): SessionRow => {
  const expected: Amounts = { ...zeroAmounts, cash: 2000, card: 5000, "store-credit": 300, points: 100 };
  const counted = { ...expected };
  for (const [m, d] of Object.entries(diff)) counted[m as keyof Amounts] += d;
  return { id: "ses1", storeId: "loc-store-khan", status: "closed", closedAt: at(2026, 12, 10, 21), counted, expected, ...over } as SessionRow;
};

describe("shipment-late: the SLA boundary", () => {
  it("paid exactly 2 days ago is raised, due today", () => {
    const [i] = kind(selling({ orders: [order(at(2026, 12, 8, 14))] }, "2026-12-10"), "shipment-late");
    expect(i).toMatchObject({ dueAt: "2026-12-10", severity: "warning", ownerId: wh.id });
  });
  it("paid 1 day ago is not raised yet", () => {
    expect(kind(selling({ orders: [order(at(2026, 12, 9, 14))] }, "2026-12-10"), "shipment-late")).toHaveLength(0);
  });
  it("paid at 23:59 local two days back is raised (whole days count, not hours)", () => {
    expect(kind(selling({ orders: [order(at(2026, 12, 8, 23, 59))] }, "2026-12-10"), "shipment-late")).toHaveLength(1);
  });
  it("paid at 00:30 local yesterday-but-one is late only once its local date + 2 arrives (across midnight local)", () => {
    // 00:30 local on 9 Dec is still 8 Dec in UTC for zones east of Greenwich; the SLA counts from the local payment day.
    const paid = at(2026, 12, 9, 0, 30);
    expect(kind(selling({ orders: [order(paid)] }, "2026-12-10"), "shipment-late")).toHaveLength(0);
    const [i] = kind(selling({ orders: [order(paid)] }, "2026-12-11"), "shipment-late");
    expect(i.dueAt).toBe("2026-12-11");
  });
  it("paid at 23:30 local is due 2 days after that local date (late evening never shifts the day)", () => {
    const [i] = kind(selling({ orders: [order(at(2026, 12, 8, 23, 30))] }, "2026-12-12"), "shipment-late");
    expect(i.dueAt).toBe("2026-12-10");
  });
  it("well past the SLA it is still raised and reads as overdue", () => {
    const [i] = kind(selling({ orders: [order(at(2026, 11, 1))] }, "2026-12-10"), "shipment-late");
    expect(i.dueAt).toBe("2026-11-03");
    expect(i.deadline).toMatch(/^Overdue since/);
  });
});

describe("shipment-late: which lines count", () => {
  const today = "2026-12-10";
  const paid = at(2026, 12, 1);
  it("a fully cancelled order (nothing reserved) is not raised", () => {
    expect(kind(selling({ orders: [order(paid, [{ qty: 2, cancelledQty: 2, reservedQty: 0 }])] }, today), "shipment-late")).toHaveLength(0);
  });
  it("a line waiting for stock with reservedQty 0 is not raised", () => {
    expect(kind(selling({ orders: [order(paid, [{ qty: 3, reservedQty: 0 }])] }, today), "shipment-late")).toHaveLength(0);
  });
  it("a partly shipped line with reserved pieces remaining is raised and counts only the reserved pieces", () => {
    const [i] = kind(selling({ orders: [order(paid, [{ qty: 3, shippedQty: 1, reservedQty: 2 }])] }, today), "shipment-late");
    expect(i.title).toMatch(/: 2 pieces not shipped$/);
  });
  it("one cancelled line and one reserved line: raised, counting the reserved line only, in the singular", () => {
    const [i] = kind(selling({ orders: [order(paid, [{ qty: 2, cancelledQty: 2, reservedQty: 0 }, { reservedQty: 1 }])] }, today), "shipment-late");
    expect(i.title).toMatch(/: 1 piece not shipped$/);
  });
  it("a waiting line does not hide a reserved line on the same order", () => {
    expect(kind(selling({ orders: [order(paid, [{ qty: 2, reservedQty: 0 }, { reservedQty: 1 }])] }, today), "shipment-late")).toHaveLength(1);
  });
  it("clears after the ship: the same order with the reserved piece shipped raises nothing", () => {
    expect(kind(selling({ orders: [order(paid)] }, today), "shipment-late")).toHaveLength(1);
    expect(kind(selling({ orders: [order(paid, [{ reservedQty: 0, shippedQty: 1 }])] }, today), "shipment-late")).toHaveLength(0);
  });
  it("two late orders give two items with distinct ids", () => {
    const items = kind(selling({ orders: [order(paid), order(paid, [{}], "o2")] }, today), "shipment-late");
    expect(new Set(items.map((i) => i.id)).size).toBe(2);
  });
});

describe("delivery-failed", () => {
  const today = "2026-12-10";
  it("attempt 1: warning, due the day after it, says attempt 1", () => {
    const [i] = kind(selling({ orders: [order(at(2026, 12, 1))], shipments: [shipment("undelivered", [at(2026, 12, 5)])] }, today), "delivery-failed");
    expect(i).toMatchObject({ severity: "warning", dueAt: "2026-12-06", ownerId: sup.id });
    expect(i.title).toContain("attempt 1");
  });
  it("attempt 2: due the day after the LAST attempt, not the first", () => {
    const [i] = kind(selling({ shipments: [shipment("undelivered", [at(2026, 12, 3), at(2026, 12, 7)])] }, today), "delivery-failed");
    expect(i).toMatchObject({ severity: "warning", dueAt: "2026-12-08" });
    expect(i.title).toContain("attempt 2");
    expect(i.body).toContain("Reason 2");
  });
  it("attempt 3 (RTO in transit): critical, due the day after the third attempt", () => {
    const [i] = kind(selling({ shipments: [shipment("rto-in-transit", [at(2026, 12, 3), at(2026, 12, 4), at(2026, 12, 6)])] }, today), "delivery-failed");
    expect(i).toMatchObject({ severity: "critical", dueAt: "2026-12-07" });
    expect(i.title).toContain("3 failed attempts");
  });
  it("delivered after a failed attempt clears it; so does the RTO arriving back", () => {
    expect(kind(selling({ shipments: [shipment("delivered", [at(2026, 12, 5)])] }, today), "delivery-failed")).toHaveLength(0);
    expect(kind(selling({ shipments: [shipment("out-for-delivery", [at(2026, 12, 5)])] }, today), "delivery-failed")).toHaveLength(0);
    expect(kind(selling({ shipments: [shipment("rto-received", [at(2026, 12, 3), at(2026, 12, 4), at(2026, 12, 6)])] }, today), "delivery-failed")).toHaveLength(0);
  });
  it("the deadline crosses a year end", () => {
    const [i] = kind(selling({ shipments: [shipment("undelivered", [at(2026, 12, 31, 18)])] }, "2027-01-02"), "delivery-failed");
    expect(i.dueAt).toBe("2027-01-01");
  });
  it("an attempt logged at 00:30 local counts on its local day (across midnight local)", () => {
    const [i] = kind(selling({ shipments: [shipment("undelivered", [at(2026, 12, 5, 0, 30)])] }, today), "delivery-failed");
    expect(i.dueAt).toBe("2026-12-06");
  });
  it("an unknown order still produces a readable title", () => {
    const [i] = kind(selling({ orders: [], shipments: [shipment("undelivered", [at(2026, 12, 5)])] }, today), "delivery-failed");
    expect(i.title).not.toMatch(/undefined/);
  });
});

describe("review-negative", () => {
  const today = "2026-12-10";
  it("2 stars is raised; 3 stars is not", () => {
    expect(kind(selling({ reviews: [review(2)] }, today), "review-negative")).toHaveLength(1);
    expect(kind(selling({ reviews: [review(3)] }, today), "review-negative")).toHaveLength(0);
  });
  it("1 star reads in the singular", () => {
    expect(kind(selling({ reviews: [review(1)] }, today), "review-negative")[0].title).toContain("1 star:");
  });
  it("handled clears it", () => {
    expect(kind(selling({ reviews: [review(1, { handled: { by: "u-s", at: "2026-12-10", note: "Called and exchanged" } })] }, today), "review-negative")).toHaveLength(0);
  });
  it("goes to support, links to the customer page, due the next day across a month end", () => {
    const [i] = kind(selling({ reviews: [review(2, { at: "2026-11-30", customerId: "cus-9" })] }, today), "review-negative");
    expect(i).toMatchObject({ ownerId: sup.id, recordHref: "/selling/customers/view?id=cus-9", dueAt: "2026-12-01", severity: "warning" });
  });
  it("without a customer name it still says who in plain words", () => {
    const [i] = kind(selling({ reviews: [review(2)], customerName: undefined }, today), "review-negative");
    expect(i.title).toMatch(/^A customer left 2 stars/);
  });
});

describe("till-difference", () => {
  const today = "2026-12-11";
  const till = (s: SessionRow[]) => kind(selling({ sessions: s }, today), "till-difference");
  it("a difference in a non-cash method only is raised", () => {
    const [i] = till([session({ card: -150 })]);
    expect(i.title).toContain("₹150 short");
  });
  it("a difference only in points or store credit is raised", () => {
    expect(till([session({ points: 10 })])).toHaveLength(1);
    expect(till([session({ "store-credit": -1 })])).toHaveLength(1);
  });
  it("all zero is not raised", () => {
    expect(till([session({})])).toHaveLength(0);
  });
  it("float noise below a paisa is not a difference", () => {
    const s = session({}, { counted: { ...zeroAmounts, cash: 0.1 + 0.2 }, expected: { ...zeroAmounts, cash: 0.3 } });
    expect(till([s])).toHaveLength(0);
  });
  it("one paisa short is a difference", () => {
    expect(till([session({ cash: -0.01 })])).toHaveLength(1);
  });
  it("an open session is not raised, even with amounts on it", () => {
    expect(till([session({ cash: -200 }, { status: "open" })])).toHaveLength(0);
    expect(till([session({}, { status: "open", counted: undefined, expected: undefined, closedAt: undefined })])).toHaveLength(0);
  });
  it("reviewed clears it", () => {
    expect(till([session({ cash: -200 }, { status: "reviewed" })])).toHaveLength(0);
  });
  it("short vs over", () => {
    expect(till([session({ cash: -200 })])[0].title).toContain("₹200 short");
    expect(till([session({ cash: 75 })])[0].title).toContain("₹75 over");
  });
  it("the title shows the net across methods", () => {
    expect(till([session({ cash: -300, card: 100 })])[0].title).toContain("₹200 short");
    expect(till([session({ cash: -100, card: 250, points: 50 })])[0].title).toContain("₹200 over");
  });
  it("differences that net to zero are still raised (any difference)", () => {
    expect(till([session({ cash: -200, card: 200 })])).toHaveLength(1);
  });
  it("a net-zero difference names the methods that do not match instead of '₹0 over'", () => {
    const [i] = till([session({ cash: -200, card: 200 })]);
    expect(i.title).toBe("Methods don't match at Khan Market (cash −₹200, card +₹200)");
    expect(i.title).not.toMatch(/₹0/);
  });
  it("goes to finance, due the day after closing, across a year end", () => {
    const [i] = kind(selling({ sessions: [session({ cash: -200 }, { closedAt: at(2026, 12, 31, 21) })] }, "2027-01-02"), "till-difference");
    expect(i).toMatchObject({ ownerId: fin.id, dueAt: "2027-01-01", severity: "warning" });
  });
  it("closed at 00:30 local counts on its local day (across midnight local)", () => {
    const [i] = kind(selling({ sessions: [session({ cash: -200 }, { closedAt: at(2027, 1, 1, 0, 30) })] }, "2027-01-05"), "till-difference");
    expect(i.dueAt).toBe("2027-01-02");
  });
  it("shows the reason given, or says none was", () => {
    expect(till([session({ cash: -200 }, { differenceReason: "Change given twice" })])[0].body).toContain("Change given twice");
    expect(till([session({ cash: -200 })])[0].body).toBe("No reason was given.");
  });
});

describe("owners", () => {
  const data = { orders: [order(at(2026, 12, 1))], shipments: [shipment("undelivered", [at(2026, 12, 5)])], reviews: [review(1)], sessions: [session({ cash: -200 })] };
  const owners = (u: Person[]) => Object.fromEntries(selling({ ...data, users: u }, "2026-12-11").map((i) => [i.kind, i.ownerId]));
  it("the first user in the role owns it", () => {
    expect(owners(users)).toEqual({ "shipment-late": wh.id, "delivery-failed": sup.id, "review-negative": sup.id, "till-difference": fin.id });
  });
  it("with no warehouse, support or finance user, the founder owns all four (never empty)", () => {
    const o = owners([store, auditor, founder]);
    expect(Object.values(o)).toEqual([founder.id, founder.id, founder.id, founder.id]);
  });
  it("an inactive finance user is skipped for the next finance user", () => {
    expect(owners([active(founder), inactive(fin), active(fin2)])["till-difference"]).toBe(fin2.id);
  });
  it("an inactive finance user alone falls back to the founder", () => {
    expect(owners([active(founder), inactive(fin)])["till-difference"]).toBe(founder.id);
  });
  it("with no founder at all, the first active user owns it (never empty)", () => {
    const o = owners([inactive(sup), active(store), active(auditor)]);
    expect(Object.values(o)).toEqual([store.id, store.id, store.id, store.id]);
  });
  it("the fallback is the first ACTIVE founder", () => {
    const f2: Person = { id: "u-f2", name: "Co-founder", role: "founder" };
    expect(owners([inactive(founder), active(f2)])["till-difference"]).toBe(f2.id);
  });
});

describe("visibility per role", () => {
  const data = { orders: [order(at(2026, 12, 1))], shipments: [shipment("rto-in-transit", [at(2026, 12, 3), at(2026, 12, 4), at(2026, 12, 5)])], reviews: [review(2)], sessions: [session({ card: -50 })] };
  const kinds = (u: Person) => itemsFor(buildAttention(base(data), u, "2026-12-11"), u).map((i) => i.kind).filter((k) => k !== "stock-out").sort();
  it("warehouse, support and finance each see their own kinds", () => {
    expect(kinds(wh)).toEqual(["shipment-late"]);
    expect(kinds(sup)).toEqual(["delivery-failed", "review-negative"]);
    expect(kinds(fin)).toEqual(["till-difference"]);
  });
  it("a store user sees none, even for a till at their own store", () => {
    expect(kinds(store)).toEqual([]);
  });
  it("the founder and the auditor see all four", () => {
    const all = ["delivery-failed", "review-negative", "shipment-late", "till-difference"];
    expect(kinds(founder)).toEqual(all);
    expect(kinds(auditor)).toEqual(all);
  });
});

describe("empty and missing input", () => {
  it("no selling data at all raises nothing and does not crash", () => {
    expect(selling({}, "2026-12-10")).toEqual([]);
    expect(selling({ orders: [], shipments: [], reviews: [], sessions: [] }, "2026-12-10")).toEqual([]);
  });
  it("buildAttention without selling stores still works", () => {
    expect(() => buildAttention(base({}), founder, "2026-12-10")).not.toThrow();
  });
  it("the four kinds are registered", () => {
    for (const k of ["shipment-late", "delivery-failed", "review-negative", "till-difference"]) expect(ATTENTION_KINDS).toContain(k);
  });
});

describe("inputs are never mutated", () => {
  const deepFreeze = <T>(o: T): T => {
    if (o && typeof o === "object") {
      for (const v of Object.values(o)) deepFreeze(v);
      Object.freeze(o);
    }
    return o;
  };
  it("frozen inputs build the same items and stay unchanged", () => {
    const data = {
      orders: [order(at(2026, 12, 1), [{ qty: 3, shippedQty: 1, reservedQty: 2 }])],
      shipments: [shipment("undelivered", [at(2026, 12, 4), at(2026, 12, 5)])],
      reviews: [review(1)],
      sessions: [session({ cash: -300, card: 100 })],
    };
    const before = structuredClone(data);
    deepFreeze(data);
    expect(() => selling(data, "2026-12-11")).not.toThrow();
    expect(selling(data, "2026-12-11")).toHaveLength(4);
    expect(data).toEqual(before);
  });
});

describe("the seed, on 10 Dec 2026", () => {
  const seedUsers = userSeed as unknown as Person[];
  const items = sellingItems(
    base({
      users: seedUsers,
      orders: [...orderSeed, ...shippedOrderSeed] as never,
      shipments: shipmentSeed as never,
      reviews: reviewSeed as never,
      sessions: sessionSeed as never,
    }),
    "2026-12-10",
  );
  const count = (k: string) => kind(items, k).length;
  it("exact counts per kind: 19 late, 3 failed (1 critical), 2 negative reviews, 1 till difference", () => {
    expect([count("shipment-late"), count("delivery-failed"), count("review-negative"), count("till-difference")]).toEqual([19, 3, 2, 1]);
    expect(kind(items, "delivery-failed").filter((i) => i.severity === "critical").map((i) => i.ref).sort()).toEqual(["SHP-000006"]);
  });
  it("the late orders are exactly those paid on or before 8 Dec with a reserved piece", () => {
    expect(kind(items, "shipment-late").map((i) => i.ref).sort()).toEqual([
      "ENZ-100230", "ENZ-100231", "ENZ-100232", "ENZ-100233", "ENZ-100235", "ENZ-100236", "ENZ-100237", "ENZ-100238", "ENZ-100240",
      "ENZ-100241", "ENZ-100242", "ENZ-100244", "ENZ-100246", "ENZ-100247", "ENZ-100249", "ENZ-100250", "ENZ-100263", "ENZ-100264", "ENZ-100265",
    ]);
  });
  it("the owners are Rajesh, Neha and Farah", () => {
    const owners = (k: string) => [...new Set(kind(items, k).map((i) => i.ownerId))];
    expect(owners("shipment-late")).toEqual(["usr-rajesh"]);
    expect(owners("delivery-failed")).toEqual(["usr-neha"]);
    expect(owners("review-negative")).toEqual(["usr-neha"]);
    expect(owners("till-difference")).toEqual(["usr-farah"]);
  });
  it("today's date in this run is a valid local date (sanity for the helpers)", () => {
    expect(ymd(new Date(at(2026, 12, 10)))).toBe("2026-12-10");
  });
});
