import { describe, expect, it } from "vitest";

import type { PurchaseOrder } from "../procurement/purchase-order";
import { missingDocuments } from "./arrival";
import { createIncoming, endIncoming, expectedArrivals, incomingState, onTheWay, recordStep, setPapers, shippable, type IncomingData, type IncomingShipment } from "./incoming";

const ctx = { user: { id: "u1", name: "Asha", role: "founder" as const }, at: "2026-12-01T10:00:00Z" };
const line = { id: "l1", materialId: "m1", qty: 400, uom: "kg" as const, rate: 1, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-10", receivedQty: 0, invoicedQty: 0 };
const po = { id: "po1", number: "PO-1", status: "confirmed", supplierId: "s1", companyId: "c1", currency: "EUR", deliverToId: "w1", lines: [line] } as unknown as PurchaseOrder;
const data: IncomingData = { pos: [po], suppliers: [{ id: "s1", country: "Italy" }], locations: [{ id: "w1", country: "India" }], shipments: [], arrivals: [], receipts: [] };
const planned = { departed: "2026-12-02", landed: "2026-12-05", cleared: "2026-12-06", arrives: "2026-12-07" };
const make = (qty: number, d: IncomingData = data) => createIncoming({ mode: "sea", carrier: "Sea Line", lines: [{ poId: "po1", poLineId: "l1", qty }], planned }, ctx, d);
const ship = (qty = 250): IncomingShipment => {
  const r = make(qty);
  if (!r.ok) throw new Error(r.error);
  return { ...r.patch, id: "i1", createdAt: ctx.at, updatedAt: ctx.at };
};

describe("incoming shipments", () => {
  it("offers 150 and allows 170 with 250 already on the way", () => {
    const shipments = [ship()];
    expect(shippable(line, shipments, [], [])).toEqual({ offer: 150, max: 170 });
    expect(make(170, { ...data, shipments }).ok).toBe(true);
    expect(make(171, { ...data, shipments }).ok).toBe(false);
  });

  it("is received with nothing on the way once its receipt is posted", () => {
    const s = ship();
    const arrivals = [{ id: "a1", poId: "po1", shipmentId: "i1" }];
    const receipts = [{ arrivalId: "a1", status: "posted" as const, lines: [{ poLineId: "l1", materialId: "m1", uom: "kg" as const, qty: 240, qc: "passed" as const }] }];
    expect(incomingState(s, arrivals, [])).toBe("at-the-gate");
    expect(incomingState(s, arrivals, receipts)).toBe("received");
    expect(onTheWay(s, "l1", arrivals, receipts)).toBe(0);
  });

  it("is 1 day late the day after the planned arrival", () => {
    const [row] = expectedArrivals({ shipments: [ship()], arrivals: [], receipts: [], pos: [], today: "2026-12-08" });
    expect(row).toMatchObject({ daysLate: 1, state: "planned" });
  });

  it("clears customs only with the bill of entry, and frees the quantity when lost", () => {
    const s = ship();
    s.dates.departed.actual = "2026-12-02";
    s.dates.landed!.actual = "2026-12-05";
    expect(recordStep(s, "cleared", "2026-12-06", ctx, "2026-12-08").ok).toBe(false);
    const lost = endIncoming(s, "lost", "Sank", ctx, []);
    expect(lost.ok).toBe(true);
    expect(shippable(line, [{ ...s, status: "lost" }], [], []).offer).toBe(400);
  });

  it("keeps the bill of entry once customs is cleared, but lets its number be corrected", () => {
    const s = ship();
    s.dates.cleared!.actual = "2026-12-06";
    const ticked = { ...s.documents, billOfEntry: true };
    expect(setPapers(s, s.documents, "BE-1", undefined, ctx).ok).toBe(false);
    expect(setPapers(s, ticked, " ", undefined, ctx).ok).toBe(false);
    expect(setPapers(s, ticked, "BE-2", undefined, ctx).ok).toBe(true);
  });

  it("shows no not-shipped row while an arrival without a shipment waits at the gate", () => {
    const arrivals = [{ id: "a1", poId: "po1" }];
    const rows = (receipts: IncomingData["receipts"]) => expectedArrivals({ shipments: [], arrivals, receipts, pos: [po], today: "2026-12-08" });
    expect(rows([])).toEqual([]);
    expect(rows([{ arrivalId: "a1", status: "posted", lines: [] }])).toMatchObject([{ kind: "not-shipped", id: "po1" }]);
  });

  it("asks an arrival without the new fields for all seven papers, and one within a country for three", () => {
    const documents = ship().documents;
    expect(missingDocuments({ documents })).toHaveLength(7);
    expect(missingDocuments({ documents, crossBorder: false })).toHaveLength(3);
  });
});
