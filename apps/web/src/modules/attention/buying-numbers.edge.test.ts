import { isLate, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { describe, expect, it } from "vitest";

import { buyingOverview, seasonStart } from "./buying-numbers";

const TODAY = "2026-12-10";
type Over = { due?: string; qty?: number; received?: number; rate?: number; supplierId?: string; orderDate?: string; fx?: number; tax?: number; currency?: string };
const line = (over: Over, id = "l") => ({ id, materialId: "m", qty: over.qty ?? 100, uom: "m" as const, rate: over.rate ?? 10, taxPct: over.tax ?? 0, tolerancePct: 0, dueDate: over.due ?? "2027-01-01", receivedQty: over.received ?? 0, invoicedQty: 0 });
const po = (id: string, status: PurchaseOrder["status"], over: Over = {}): PurchaseOrder =>
  ({
    id,
    number: id,
    status,
    supplierId: over.supplierId ?? "s1",
    currency: over.currency ?? "INR",
    fxRate: over.fx ?? 1,
    orderDate: over.orderDate ?? "2026-11-01",
    lines: [line(over)],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
  }) as unknown as PurchaseOrder;

const base = { rfqs: [], requisitions: [], awaitingDecision: 0 };
const STATUSES = ["draft", "sent", "confirmed", "in-production", "shipped", "partly-received", "received", "closed", "cancelled"] as const;

describe("seasonStart boundaries (1 Apr and 1 Oct)", () => {
  it.each([
    ["2026-03-31", "2025-10-01"],
    ["2026-04-01", "2026-04-01"],
    ["2026-09-30", "2026-04-01"],
    ["2026-10-01", "2026-10-01"],
    ["2026-12-31", "2026-10-01"],
    ["2027-01-01", "2026-10-01"],
  ])("%s is in the season that started %s", (today, start) => {
    expect(seasonStart(today)).toBe(start);
  });
});

describe("committed this season", () => {
  it("counts an order placed on the season's first day; not the day before", () => {
    const o = buyingOverview({ ...base, pos: [po("on", "sent", { orderDate: "2026-04-01" }), po("before", "sent", { orderDate: "2026-03-31" })] }, "2026-04-01");
    expect(o.committedSince).toBe("2026-04-01");
    expect(o.committedInr).toBe(1000);
  });

  it("on 1 Oct the spring season's orders no longer count", () => {
    const o = buyingOverview({ ...base, pos: [po("spring", "closed", { orderDate: "2026-09-30" }), po("autumn", "sent", { orderDate: "2026-10-01" })] }, "2026-10-01");
    expect(o.committedInr).toBe(1000);
  });

  it("drafts and cancelled orders are not committed; every other state is", () => {
    const o = buyingOverview({ ...base, pos: STATUSES.map((s) => po(s, s, { orderDate: "2026-11-01" })) }, TODAY);
    expect(o.committedInr).toBe(7 * 1000);
  });

  it("is in rupees with the order's fx rate", () => {
    const o = buyingOverview({ ...base, pos: [po("eur", "sent", { currency: "EUR", fx: 90.4, rate: 1, qty: 100 })] }, TODAY);
    expect(o.committedInr).toBe(9040);
  });
});

describe("open order value", () => {
  it("is in rupees with fx, tax included, and counts sent through partly received", () => {
    const o = buyingOverview(
      { ...base, pos: [po("a", "sent", { currency: "USD", fx: 83.6, rate: 2, qty: 10 }), po("b", "partly-received", { tax: 5 }), po("c", "shipped"), po("d", "in-production")] },
      TODAY,
    );
    expect(o.openValueInr).toBe(Math.round(20 * 83.6) + 1050 + 1000 + 1000);
    expect(o.openCount).toBe(4);
  });

  it("a zero fx rate does not produce NaN", () => {
    const o = buyingOverview({ ...base, pos: [po("a", "sent", { fx: 0 })] }, TODAY);
    expect(Number.isFinite(o.openValueInr)).toBe(true);
  });
});

describe("late count matches isLate", () => {
  it("for every status and due date around today", () => {
    const pos = STATUSES.flatMap((s) =>
      ["2026-12-09", TODAY, "2026-12-11"].flatMap((due) => [po(`${s}-${due}`, s, { due }), po(`${s}-${due}-part`, s, { due, received: 50 }), po(`${s}-${due}-all`, s, { due, received: 100 })]),
    );
    const o = buyingOverview({ ...base, pos }, TODAY);
    expect(o.late.length).toBe(pos.filter((p) => isLate(p, TODAY)).length);
    expect(new Set(o.late.map((l) => l.po.id))).toEqual(new Set(pos.filter((p) => isLate(p, TODAY)).map((p) => p.id)));
  });

  it("due today is not late; due yesterday is 1 day late", () => {
    const o = buyingOverview({ ...base, pos: [po("today", "confirmed", { due: TODAY }), po("yday", "confirmed", { due: "2026-12-09" })] }, TODAY);
    expect(o.late.map((l) => [l.po.id, l.daysLate])).toEqual([["yday", 1]]);
  });

  it("uses the oldest line that is still to come", () => {
    const p = po("multi", "partly-received");
    p.lines = [line({ due: "2026-11-01", received: 100 }, "in"), line({ due: "2026-12-05", received: 0 }, "a"), line({ due: "2026-12-01", received: 10 }, "b")];
    const o = buyingOverview({ ...base, pos: [p] }, TODAY);
    expect(o.late[0]).toMatchObject({ dueDate: "2026-12-01", daysLate: 9 });
  });

  it("days late are counted across a year end", () => {
    const o = buyingOverview({ ...base, pos: [po("y", "sent", { due: "2026-12-30" })] }, "2027-01-02");
    expect(o.late[0].daysLate).toBe(3);
  });

  it("ties in days late are ordered by number", () => {
    const o = buyingOverview({ ...base, pos: [po("B", "sent", { due: "2026-12-01" }), po("A", "sent", { due: "2026-12-01" })] }, TODAY);
    expect(o.late.map((l) => l.po.id)).toEqual(["A", "B"]);
  });
});

describe("empty data and limits", () => {
  it("empty data gives zeros everywhere and does not crash", () => {
    const o = buyingOverview({ pos: [], rfqs: [], requisitions: [], awaitingDecision: 0 }, TODAY);
    expect(o.openValueInr).toBe(0);
    expect(o.openCount).toBe(0);
    expect(o.late).toEqual([]);
    expect(o.committedInr).toBe(0);
    expect(o.topSuppliers).toEqual([]);
    expect(Object.values(o.pipeline).every((v) => v === 0)).toBe(true);
  });

  it("shows at most five top suppliers, biggest spend first", () => {
    const pos = Array.from({ length: 7 }, (_, n) => po(`p${n}`, "sent", { supplierId: `s${n}`, rate: n + 1 }));
    const o = buyingOverview({ ...base, pos }, TODAY);
    expect(o.topSuppliers.map((s) => s.supplierId)).toEqual(["s6", "s5", "s4", "s3", "s2"]);
  });

  it("a supplier with only cancelled or draft orders is not in the top list", () => {
    const o = buyingOverview({ ...base, pos: [po("c", "cancelled", { supplierId: "x" }), po("d", "draft", { supplierId: "y" })] }, TODAY);
    expect(o.topSuppliers).toEqual([]);
  });

  it("awaitingDecision is passed through as given", () => {
    expect(buyingOverview({ ...base, pos: [], awaitingDecision: 7 }, TODAY).awaitingDecision).toBe(7);
  });
});
