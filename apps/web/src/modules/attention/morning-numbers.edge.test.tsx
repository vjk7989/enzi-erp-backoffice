// S-G.18 edge: the five morning numbers on Today, with the data hooks pinned so each tile can be driven exactly.
// The session stays real (AppProviders + SESSION_KEY), so roles and inactive accounts go through the real gate.
import { orderStatus } from "@enzi/domain/sales/order";
import { formatINR } from "@enzi/ui";
import { render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { readUsers, saveUsers } from "@/src/data/users";

import { MorningNumbers } from "./morning-numbers";

/* ---------- pinned data ---------- */

const st = vi.hoisted(() => ({
  loading: false,
  invoices: [] as unknown[],
  notes: [] as unknown[],
  orders: [] as { id: string; lines: unknown[] }[],
  shipments: [] as { orderId: string; status: string; shippedAt?: string; lines: { qty: number }[] }[],
  returns: [] as unknown[],
  pos: [] as unknown[],
  movements: [] as unknown[],
  levels: [] as unknown[],
  styles: [] as unknown[],
  locations: [] as unknown[],
  calls: 0,
}));

vi.mock("@/src/modules/selling/reports/use-selling-data", () => ({
  useSellingData: () => {
    st.calls++;
    return {
      loading: st.loading,
      invoices: st.invoices,
      notes: st.notes,
      orders: st.orders,
      shipments: st.shipments,
      returns: st.returns,
      sessions: [],
      status: (o: { id: string; lines: never[] }) => orderStatus(o, st.shipments.filter((s) => s.orderId === o.id)),
    };
  },
}));
vi.mock("@/src/modules/buying/purchase-orders/data", async (orig) => {
  const m = await orig<typeof import("@/src/modules/buying/purchase-orders/data")>();
  return { ...m, poHooks: { ...m.poHooks, useList: () => (st.calls++, { isPending: st.loading, data: { items: st.pos } }) } };
});
vi.mock("@/src/modules/stock/ledger/data", async (orig) => ({
  ...(await orig<typeof import("@/src/modules/stock/ledger/data")>()),
  useMovements: () => (st.calls++, { isPending: st.loading, data: st.movements }),
}));
vi.mock("@/src/modules/stock/levels/data", async (orig) => {
  const m = await orig<typeof import("@/src/modules/stock/levels/data")>();
  return { ...m, levelHooks: { ...m.levelHooks, useList: () => (st.calls++, { isPending: st.loading, data: { items: st.levels } }) } };
});
vi.mock("@/src/modules/stock/styles/data", async (orig) => {
  const m = await orig<typeof import("@/src/modules/stock/styles/data")>();
  return { ...m, stylesHooks: { ...m.stylesHooks, useList: () => (st.calls++, { isPending: st.loading, data: { items: st.styles } }) } };
});
vi.mock("@/src/modules/buying/masters", async (orig) => ({
  ...(await orig<typeof import("@/src/modules/buying/masters")>()),
  useMasters: () => (st.calls++, { loading: st.loading, locations: st.locations }),
}));

/* ---------- builders ---------- */

const doc = (number: string, date: string, total: number, qty = 1) => ({
  number,
  date,
  supplierGstin: "27AAAAA0000A1Z5",
  lines: [{ qty }],
  totals: { taxable: total, cgst: 0, sgst: 0, igst: 0, total },
});
const note = (original: string, date: string, total: number) => ({ ...doc(`MH-CN-2627-${original.slice(-5)}`, date, total), originalInvoiceNumber: original });
const line = (o: Partial<{ qty: number; cancelledQty: number; shippedQty: number; reservedQty: number }> = {}) => ({
  skuId: "sku-a",
  unitPrice: 1000,
  qty: 1,
  cancelledQty: 0,
  shippedQty: 0,
  reservedQty: 0,
  ...o,
});
const order = (id: string, lines = [line()], paidAt = "2026-11-01T05:00:00.000Z") => ({
  id,
  number: `SO-${id}`,
  payment: { paidAt, amount: 1000, storeCredit: 0 },
  lines,
});
const po = (id: string, status: string, l: Partial<{ dueDate: string; qty: number; receivedQty: number; cancelledQty: number }> = {}) => ({
  id,
  number: `PO-${id}`,
  supplierId: "sup-1",
  status,
  orderDate: "2026-10-05",
  fxRate: 1,
  charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
  lines: [{ dueDate: "2026-12-01", qty: 10, receivedQty: 0, cancelledQty: 0, rate: 100, discountPct: 0, taxPct: 0, tolerancePct: 0, ...l }],
});
const store = (id: string, status = "active") => ({ id, kind: "store", status, name: id });
const style = (code: string, status = "active") => ({ id: `sty-${code}`, code, season: "AW26", status, colours: [{ code: "BLK", name: "Black" }], sizes: ["M"] });
const skuId = (code: string) => `sku-${code}-blk-m`.toLowerCase();
const mv = (locationId: string, skuIdv: string, qty: number, state = "ready") => ({ id: `${locationId}-${skuIdv}-${qty}`, at: "2026-11-01T05:00:00.000Z", kind: "receipt", locationId, skuId: skuIdv, state, qty, ownerId: "co-1" });
const ret = (createdAt: string, qty: number, type = "customer", status = "received") => ({ orderId: "o1", type, status, createdAt, lines: [{ skuId: "sku-a", qty, reason: "size" }] });
const shipped = (shippedAt: string, qty: number) => ({ orderId: "ship-only", status: "shipped", shippedAt, lines: [{ qty }] });

/* ---------- harness ---------- */

const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Kolkata";
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const at = (iso: string) => vi.setSystemTime(new Date(iso));
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-12-11T03:30:00Z"); // 09:00 IST, 11 Dec 2026
  Object.assign(st, { loading: false, invoices: [], notes: [], orders: [], shipments: [], returns: [], pos: [], movements: [], levels: [], styles: [], locations: [], calls: 0 });
});
afterEach(() => vi.useRealTimers());

const as = (userId = "usr-sujith") => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<MorningNumbers />, { wrapper: AppProviders });
};
const tile = (label: string) => screen.getByText(label).closest("a") as HTMLAnchorElement;
const text = (label: string) => tile(label).textContent ?? "";
const SALES = "Yesterday's sales";
const OUTS = "Stock-outs now";
const UNSHIPPED = "Orders not shipped";
const LATE = "Late POs";
const RATE = "Returns rate, 30 days";
const startsWithCount = (label: string, n: number) => expect(text(label).replace(label, "")).toMatch(new RegExp(`^${n}(\\D|$)`));

/* ---------- yesterday ---------- */

describe("Yesterday's sales: which day is yesterday (IST)", () => {
  const sales = () => [doc("MH-BD-2627-00001", "2026-12-10", 1000), doc("MH-BD-2627-00002", "2026-12-11", 7000), doc("MH-BD-2627-00003", "2026-12-09", 9000)];

  it("at 00:30 IST (still the previous day in UTC) yesterday is the IST day before", async () => {
    at("2026-12-10T19:00:00Z"); // 00:30 IST on 11 Dec
    st.invoices = sales();
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toContain(formatINR(1000));
    expect(text(SALES)).not.toContain(formatINR(9000));
  });

  it("at 23:59 IST yesterday is still the IST day before", async () => {
    at("2026-12-11T18:29:00Z"); // 23:59 IST on 11 Dec
    st.invoices = sales();
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toContain(`${formatINR(1000)}Store ${formatINR(1000)}`);
  });

  it("an invoice dated the day before yesterday (even if issued at 23:59) is left out; one dated today is left out", async () => {
    st.invoices = sales();
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).not.toContain(formatINR(8000));
    expect(text(SALES)).not.toContain(formatINR(7000));
    expect(text(SALES)).not.toContain(formatINR(10000));
  });

  it.each([
    ["month end", "2026-03-01T03:30:00Z", "2026-02-28", "2026-03-01"],
    ["year end", "2027-01-01T03:30:00Z", "2026-12-31", "2027-01-01"],
    ["leap day", "2028-03-01T03:30:00Z", "2028-02-29", "2028-02-28"],
    ["year end at 00:30 IST", "2026-12-31T19:00:00Z", "2026-12-31", "2026-12-30"],
  ])("across a %s yesterday is %s", async (_n, now, yesterday, other) => {
    at(now);
    st.invoices = [doc("MH-KM-2627-00001", yesterday, 2500), doc("MH-KM-2627-00002", other, 99)];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toContain(`${SALES}${formatINR(2500)}`);
    expect(text(SALES)).not.toContain(formatINR(2599));
  });

  it("a credit note dated yesterday reduces sales on the channel of the invoice it credits", async () => {
    st.invoices = [doc("MH-W-2627-00001", "2026-12-10", 5000), doc("MH-BD-2627-00002", "2026-12-10", 3000)];
    st.notes = [note("MH-W-2627-00001", "2026-12-10", 1200)];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(6800)}Store ${formatINR(3000)} · Online ${formatINR(3800)}`);
  });

  it("a credit note yesterday against an older invoice still reduces yesterday's total", async () => {
    st.invoices = [doc("MH-BD-2627-00001", "2026-11-20", 4000), doc("MH-BD-2627-00002", "2026-12-10", 3000)];
    st.notes = [note("MH-BD-2627-00001", "2026-12-10", 1000)];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(2000)}Store ${formatINR(2000)} · Online ${formatINR(0)}`);
  });

  it("a credit note dated today does not touch yesterday", async () => {
    st.invoices = [doc("MH-BD-2627-00001", "2026-12-10", 3000)];
    st.notes = [note("MH-BD-2627-00001", "2026-12-11", 3000)];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toContain(`${SALES}${formatINR(3000)}`);
  });
});

describe("Yesterday's sales: store vs online", () => {
  it("W is online; BD, KM, IN and JH all count as store", async () => {
    st.invoices = [
      doc("MH-W-2627-00001", "2026-12-10", 100),
      doc("MH-BD-2627-00001", "2026-12-10", 200),
      doc("DL-KM-2627-00001", "2026-12-10", 300),
      doc("KA-IN-2627-00001", "2026-12-10", 400),
      doc("TG-JH-2627-00001", "2026-12-10", 500),
    ];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(1500)}Store ${formatINR(1400)} · Online ${formatINR(100)}`);
  });

  it("only online sales: store is ₹0", async () => {
    st.invoices = [doc("MH-W-2627-00001", "2026-12-10", 12345)];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(12345)}Store ${formatINR(0)} · Online ${formatINR(12345)}`);
  });

  it("paise are kept in the sum, not lost to rounding per channel", async () => {
    st.invoices = [doc("MH-BD-2627-00001", "2026-12-10", 0.3), doc("MH-KM-2627-00001", "2026-12-10", 0.3), doc("MH-W-2627-00001", "2026-12-10", 0.4)];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toContain(`${SALES}${formatINR(1)}`);
  });

  it("more credited than sold yesterday shows a negative total, still a ₹ figure, never NaN", async () => {
    st.notes = [note("MH-BD-2627-00001", "2026-12-10", 500)];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(-500)}Store ${formatINR(-500)} · Online ${formatINR(0)}`);
    expect(text(SALES)).not.toMatch(/NaN|undefined/);
  });
});

describe("Yesterday's sales: business (E26.11)", () => {
  const retail = () => [doc("MH-W-2627-00001", "2026-12-10", 100), doc("MH-BD-2627-00001", "2026-12-10", 200)];

  it("an invoice to a business is its own part, inside the total and not in the store's", async () => {
    st.invoices = [...retail(), doc("MH-B-2627-000001", "2026-12-10", 84_000)];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(84_300)}Store ${formatINR(200)} · Online ${formatINR(100)} · Business ${formatINR(84_000)}`);
  });

  it("only goods back yesterday: a negative part that lowers the total", async () => {
    st.invoices = [...retail(), doc("MH-B-2627-000001", "2026-12-01", 84_000)];
    st.notes = [note("MH-B-2627-000001", "2026-12-10", 8_400)];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(-8_100)}Store ${formatINR(200)} · Online ${formatINR(100)} · Business ${formatINR(-8_400)}`);
  });

  it("delivered and all back on one day is still shown, at zero; business papers of other days are not", async () => {
    st.invoices = [...retail(), doc("MH-B-2627-000001", "2026-12-10", 84_000)];
    st.notes = [note("MH-B-2627-000001", "2026-12-10", 84_000)];
    const { unmount } = as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(300)}Store ${formatINR(200)} · Online ${formatINR(100)} · Business ${formatINR(0)}`);
    unmount();
    st.invoices = [...retail(), doc("MH-B-2627-000001", "2026-12-09", 84_000), doc("MH-B-2627-000002", "2026-12-11", 84_000)];
    st.notes = [];
    as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(300)}Store ${formatINR(200)} · Online ${formatINR(100)}`);
  });
});

/* ---------- counts ---------- */

describe("Stock-outs now", () => {
  it("no store at all: 0", async () => {
    st.styles = [style("A1")];
    st.movements = [mv("wh-1", skuId("A1"), 0)];
    st.locations = [{ id: "wh-1", kind: "warehouse", status: "active" }];
    as();
    await screen.findByText(OUTS);
    startsWithCount(OUTS, 0);
    expect(tile(OUTS).className).not.toContain("bg-attention");
  });

  it("every store in stock: 0", async () => {
    st.styles = [style("A1")];
    st.locations = [store("st-1"), store("st-2")];
    st.movements = [mv("st-1", skuId("A1"), 3), mv("st-2", skuId("A1"), 1)];
    as();
    await screen.findByText(OUTS);
    startsWithCount(OUTS, 0);
  });

  it("counts a store held SKU at 0 ready, and one with a minimum but no history; skips inactive stores and inactive styles", async () => {
    st.styles = [style("A1"), style("B2"), style("C3", "discontinued")];
    st.locations = [store("st-1"), store("st-off", "inactive")];
    st.movements = [
      mv("st-1", skuId("A1"), 2),
      mv("st-1", skuId("A1"), -2), // sold out
      mv("st-off", skuId("A1"), 0), // inactive store
      mv("st-1", skuId("C3"), 0), // style not active
      mv("st-1", skuId("A1"), 4, "reserved"), // reserved is not ready
    ];
    st.levels = [{ skuId: skuId("B2"), locationId: "st-1", min: 2 }, { skuId: skuId("B2"), locationId: "st-off", min: 2 }];
    as();
    await screen.findByText(OUTS);
    startsWithCount(OUTS, 2);
    expect(tile(OUTS).className).toContain("bg-attention");
  });

  it("a minimum of 0 with no history is not a stock-out", async () => {
    st.styles = [style("A1")];
    st.locations = [store("st-1")];
    st.levels = [{ skuId: skuId("A1"), locationId: "st-1", min: 0 }];
    as();
    await screen.findByText(OUTS);
    startsWithCount(OUTS, 0);
  });
});

describe("Orders not shipped", () => {
  it("counts paid/reserved/waiting/picked/packed; leaves out cancelled, shipped, delivered", async () => {
    st.orders = [
      order("waiting"),
      order("reserved", [line({ reservedQty: 1 })]),
      order("picked", [line({ reservedQty: 1 })]),
      order("packed", [line({ reservedQty: 1 })]),
      order("cancelled", [line({ cancelledQty: 1 })]),
      order("shipped", [line({ shippedQty: 1 })]),
      order("delivered", [line({ shippedQty: 1 })]),
      order("part-cancelled", [line({ cancelledQty: 1 }), line({ qty: 2 })]),
    ];
    st.shipments = [
      { orderId: "picked", status: "picked", lines: [{ qty: 1 }] },
      { orderId: "packed", status: "packed", lines: [{ qty: 1 }] },
      { orderId: "delivered", status: "delivered", shippedAt: "2026-12-01", lines: [{ qty: 1 }] },
    ];
    as();
    await screen.findByText(UNSHIPPED);
    startsWithCount(UNSHIPPED, 5);
    expect(tile(UNSHIPPED).className).toContain("bg-attention");
  });

  it("an order paid long ago and still not shipped is counted (no date window)", async () => {
    st.orders = [order("old", [line()], "2025-01-01T05:00:00.000Z")];
    as();
    await screen.findByText(UNSHIPPED);
    startsWithCount(UNSHIPPED, 1);
  });

  it("all cancelled or shipped: 0 and not flagged", async () => {
    st.orders = [order("c", [line({ cancelledQty: 1 })]), order("s", [line({ shippedQty: 1 })])];
    as();
    await screen.findByText(UNSHIPPED);
    startsWithCount(UNSHIPPED, 0);
    expect(tile(UNSHIPPED).className).not.toContain("bg-attention");
  });
});

describe("Late POs", () => {
  it("counts live POs with a line past due and not fully received; leaves out received, cancelled, closed and draft", async () => {
    st.pos = [
      po("sent", "sent"),
      po("partly", "partly-received", { receivedQty: 4 }),
      po("prod", "in-production"),
      po("received", "received"),
      po("cancelled", "cancelled"),
      po("closed", "closed"),
      po("draft", "draft"),
      po("full", "partly-received", { receivedQty: 10 }),
      po("rest-cancelled", "confirmed", { receivedQty: 6, cancelledQty: 4 }),
    ];
    as();
    await screen.findByText(LATE);
    startsWithCount(LATE, 3);
  });

  it("due today is not late yet; due yesterday is", async () => {
    st.pos = [po("today", "sent", { dueDate: "2026-12-11" }), po("yday", "sent", { dueDate: "2026-12-10" })];
    as();
    await screen.findByText(LATE);
    startsWithCount(LATE, 1);
  });

  it("due-today flips to late only after IST midnight, not UTC midnight", async () => {
    at("2026-12-11T18:29:00Z"); // 23:59 IST on 11 Dec
    st.pos = [po("today", "sent", { dueDate: "2026-12-11" })];
    as();
    await screen.findByText(LATE);
    startsWithCount(LATE, 0);
  });
});

/* ---------- returns ---------- */

describe("Returns rate, 30 days", () => {
  it("nothing shipped and nothing returned: '—', never NaN or 0.0%", async () => {
    as();
    await screen.findByText(RATE);
    expect(text(RATE)).toContain("—");
    expect(text(RATE)).not.toMatch(/NaN|Infinity|%/);
  });

  it("returns but no shipments in the window: still '—', never Infinity", async () => {
    st.returns = [ret("2026-12-05T05:00:00.000Z", 3)];
    st.shipments = [shipped("2026-10-01", 10)]; // outside the 30 days
    as();
    await screen.findByText(RATE);
    expect(text(RATE)).toContain("—");
    expect(text(RATE)).not.toMatch(/Infinity|NaN|%/);
  });

  it("one decimal percentage of web returns over pieces shipped; store and declined returns left out", async () => {
    st.shipments = [shipped("2026-12-01", 6)];
    st.returns = [ret("2026-12-05T05:00:00.000Z", 1), ret("2026-12-05T05:00:00.000Z", 5, "store"), ret("2026-12-05T05:00:00.000Z", 5, "customer", "declined")];
    as();
    await screen.findByText(RATE);
    expect(text(RATE)).toContain("16.7%");
    expect(text(RATE)).toContain("1 of 6 pieces");
  });

  it("the window is 30 days with today: a shipment 29 days ago counts, 30 days ago does not", async () => {
    st.shipments = [shipped("2026-11-12", 4), shipped("2026-11-11", 100)];
    st.returns = [ret("2026-12-10T05:00:00.000Z", 1)];
    as();
    await screen.findByText(RATE);
    expect(text(RATE)).toContain("25.0%");
    expect(text(RATE)).toContain("1 of 4 pieces");
  });

  it("more returned than shipped reads above 100%, not capped or broken", async () => {
    st.shipments = [shipped("2026-12-10", 2)];
    st.returns = [ret("2026-12-10T05:00:00.000Z", 3)];
    as();
    await screen.findByText(RATE);
    expect(text(RATE)).toContain("150.0%");
  });
});

/* ---------- empty data, links, loading ---------- */

describe("Empty data", () => {
  it("all five tiles show ₹0, 0 or '—', never NaN, undefined or null", async () => {
    const { container } = as();
    await screen.findByText(SALES);
    expect(text(SALES)).toBe(`${SALES}${formatINR(0)}Store ${formatINR(0)} · Online ${formatINR(0)}`);
    expect(formatINR(0)).toContain("₹");
    for (const l of [OUTS, UNSHIPPED, LATE]) startsWithCount(l, 0);
    expect(text(RATE)).toContain("—");
    expect(container.textContent).not.toMatch(/NaN|undefined|null|Infinity/);
    expect(container.querySelectorAll('[data-slot="kpi-strip-item"]')).toHaveLength(5);
    expect(container.querySelector(".bg-attention")).toBeNull();
  });
});

describe("Links", () => {
  it.each([
    [SALES, "/selling/reports?report=daily-sales"],
    [OUTS, "/stock/reports?report=stock-outs"],
    [UNSHIPPED, "/selling/orders?chip=not-shipped"],
    [LATE, "/buying"],
    [RATE, "/selling/reports?report=returns"],
  ])("%s links to %s", async (label, href) => {
    as();
    await screen.findByText(label);
    expect(tile(label).getAttribute("href")).toBe(href);
  });

  it("the five tiles come in the agreed order", async () => {
    const { container } = as();
    await screen.findByText(SALES);
    expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/selling/reports?report=daily-sales",
      "/stock/reports?report=stock-outs",
      "/selling/orders?chip=not-shipped",
      "/buying",
      "/selling/reports?report=returns",
    ]);
  });
});

describe("Loading", () => {
  it("shows a busy skeleton and no tile while a query is pending", async () => {
    st.loading = true;
    as();
    expect(await screen.findByLabelText("Morning numbers")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText(SALES)).toBeNull();
    expect(document.body.textContent).not.toMatch(/NaN|undefined/);
  });
});

/* ---------- roles ---------- */

describe("who sees it", () => {
  it.each([
    ["usr-sujith", "founder", true],
    ["usr-anil", "auditor", true],
    ["usr-aditi", "sourcing", false],
    ["usr-kabir", "designer", false],
    ["usr-meera", "qc", false],
    ["usr-farah", "finance", false],
    ["usr-rajesh", "warehouse", false],
    ["usr-priya", "store", false],
    ["usr-neha", "support", false],
  ])("%s (%s) sees it: %s; others run no queries", async (id, _role, sees) => {
    const { container } = as(id);
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    if (sees) {
      expect(await screen.findByText(SALES)).toBeInTheDocument();
    } else {
      expect(screen.queryByText(SALES)).toBeNull();
      expect(screen.queryByLabelText("Morning numbers")).toBeNull();
      expect(container.textContent).toBe("");
      expect(st.calls).toBe(0);
    }
  });

  it("an inactive founder's saved session does not show the numbers", async () => {
    // The session drops a switched-off account; outside the strict console it falls back to the first active one (sourcing).
    saveUsers(readUsers().map((u) => (u.id === "usr-sujith" ? { ...u, status: "inactive" as const } : u)));
    const { container } = as("usr-sujith");
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(SALES)).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("an inactive auditor's saved session does not show the auditor the numbers", async () => {
    saveUsers(readUsers().map((u) => (u.id === "usr-anil" || u.id === "usr-sujith" ? { ...u, status: "inactive" as const } : u)));
    const { container } = as("usr-anil");
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(SALES)).toBeNull();
    expect(container.textContent).toBe("");
  });
});

