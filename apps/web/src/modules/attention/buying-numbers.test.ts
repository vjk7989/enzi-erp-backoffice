import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { describe, expect, it } from "vitest";

import { buyingOverview, seasonStart } from "./buying-numbers";

const TODAY = "2026-12-10";
const po = (id: string, status: PurchaseOrder["status"], over: { due?: string; qty?: number; received?: number; rate?: number; supplierId?: string; orderDate?: string; fx?: number } = {}): PurchaseOrder =>
  ({
    id,
    number: id,
    status,
    supplierId: over.supplierId ?? "s1",
    currency: "INR",
    fxRate: over.fx ?? 1,
    orderDate: over.orderDate ?? "2026-11-01",
    lines: [{ id: "l", materialId: "m", qty: over.qty ?? 100, uom: "m", rate: over.rate ?? 10, taxPct: 0, tolerancePct: 0, dueDate: over.due ?? "2027-01-01", receivedQty: over.received ?? 0, invoicedQty: 0 }],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
  }) as unknown as PurchaseOrder;

const base = { rfqs: [], requisitions: [], awaitingDecision: 3 };

describe("seasonStart", () => {
  it("autumn–winter runs from 1 Oct, spring–summer from 1 Apr", () => {
    expect(seasonStart("2026-12-10")).toBe("2026-10-01");
    expect(seasonStart("2027-02-01")).toBe("2026-10-01");
    expect(seasonStart("2026-06-15")).toBe("2026-04-01");
    expect(seasonStart("2026-10-01")).toBe("2026-10-01");
  });
});

describe("buyingOverview", () => {
  it("adds up open value in rupees and ignores draft, received, closed and cancelled", () => {
    const o = buyingOverview({ ...base, pos: [po("a", "sent"), po("b", "confirmed", { fx: 2 }), po("c", "draft"), po("d", "received"), po("e", "closed"), po("f", "cancelled")] }, TODAY);
    expect(o.openValueInr).toBe(1000 + 2000);
    expect(o.openCount).toBe(2);
  });

  it("lists late orders, oldest first, with days late; nothing late when all is in or not due", () => {
    const o = buyingOverview({ ...base, pos: [po("a", "sent", { due: "2026-12-08" }), po("b", "confirmed", { due: "2026-12-01" }), po("c", "confirmed", { due: "2026-12-01", received: 100 }), po("d", "draft", { due: "2026-01-01" })] }, TODAY);
    expect(o.late.map((l) => [l.po.id, l.daysLate])).toEqual([["b", 9], ["a", 2]]);
  });

  it("committed this season counts non-draft orders placed since the season began", () => {
    const o = buyingOverview({ ...base, pos: [po("a", "sent", { orderDate: "2026-10-02" }), po("b", "received", { orderDate: "2026-09-30" }), po("c", "draft", { orderDate: "2026-11-01" })] }, TODAY);
    expect(o.committedInr).toBe(1000);
    expect(o.committedSince).toBe("2026-10-01");
  });

  it("counts each pipeline stage", () => {
    const o = buyingOverview(
      {
        pos: [po("a", "sent"), po("b", "confirmed"), po("c", "in-production"), po("d", "shipped"), po("e", "partly-received"), po("f", "received")],
        rfqs: [{ status: "sent" }, { status: "quotes-in" }, { status: "draft" }] as never,
        requisitions: [{ status: "submitted" }, { status: "approved" }, { status: "approved" }] as never,
        awaitingDecision: 0,
      },
      TODAY,
    );
    expect(o.pipeline).toMatchObject({ requisitionsToApprove: 1, requisitionsApproved: 2, quotesOut: 1, quotesIn: 1, sentOrConfirmed: 2, inProduction: 1, shipped: 1, partlyReceived: 1, received: 1 });
  });

  it("ranks suppliers by spend and reports how short they delivered", () => {
    const o = buyingOverview({ ...base, pos: [po("a", "closed", { supplierId: "x", rate: 10, received: 50 }), po("b", "sent", { supplierId: "y", rate: 50 }), po("c", "confirmed", { supplierId: "x", rate: 10 }), po("d", "draft", { supplierId: "z", rate: 999 })] }, TODAY);
    expect(o.topSuppliers.map((s) => s.supplierId)).toEqual(["y", "x"]);
    expect(o.topSuppliers[1]).toMatchObject({ orders: 2, spendInr: 2000, shortPct: 75 });
  });

  it("an empty book gives zeros, not errors", () => {
    const o = buyingOverview({ ...base, pos: [] }, TODAY);
    expect(o).toMatchObject({ openValueInr: 0, late: [], committedInr: 0, topSuppliers: [] });
  });
});
