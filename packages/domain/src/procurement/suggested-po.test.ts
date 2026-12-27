import { describe, expect, it } from "vitest";
import type { FxRate, Supplier } from "../masters";
import type { PriceListEntry } from "./price-list";
import { PurchaseOrderSchema, type PurchaseOrder } from "./purchase-order";
import { draftPos, pickProblem, type PickedBuy } from "./suggested-po";

const sup = (id: string, over: Partial<Supplier> = {}) =>
  ({ id, name: `Name ${id}`, currency: "INR", paymentTerms: "Net 30", status: "active", ...over }) as Supplier;
const suppliers = [sup("s1"), sup("s2"), sup("s3", { status: "on-hold" }), sup("s4", { currency: "EUR" })];
const pick = (over: Partial<PickedBuy> = {}): PickedBuy => ({
  materialId: "m1",
  materialCode: "FAB-1",
  locationId: "loc-a",
  uom: "kg",
  suggestedQty: 760,
  defaultSupplierId: "s1",
  why: "Below min",
  qty: 760,
  supplierId: "s1",
  ...over,
});
const ctx = (over = {}) => ({
  suppliers,
  priceLists: [] as PriceListEntry[],
  pos: [] as PurchaseOrder[],
  fx: [] as FxRate[],
  user: { id: "u1", name: "Asha" },
  at: "2026-12-18T10:00:00.000Z",
  today: "2026-12-18",
  companyOf: () => "co-in",
  ...over,
});

describe("pickProblem", () => {
  it("accepts an unchanged line", () => expect(pickProblem(pick(), suppliers)).toBeNull());
  it("refuses no supplier", () => expect(pickProblem(pick({ supplierId: undefined }), suppliers)).toBe("Choose a supplier for FAB-1."));
  it("refuses a supplier on hold", () =>
    expect(pickProblem(pick({ supplierId: "s3", defaultSupplierId: "s3" }), suppliers)).toBe("Name s3 is on hold: pick another supplier for FAB-1."));
  it("refuses fractional pcs and zero qty", () => {
    expect(pickProblem(pick({ uom: "pcs", qty: 2.5, suggestedQty: 2.5 }), suppliers)).toContain("whole number");
    expect(pickProblem(pick({ qty: 0, suggestedQty: 0 }), suppliers)).toContain("above zero");
  });
  it("needs a reason for a changed qty or supplier", () => {
    expect(pickProblem(pick({ qty: 800 }), suppliers)).toBe("Say why you changed FAB-1.");
    expect(pickProblem(pick({ supplierId: "s2" }), suppliers)).toBe("Say why you changed FAB-1.");
    expect(pickProblem(pick({ qty: 800, overrideReason: "  " }), suppliers)).toBe("Say why you changed FAB-1.");
    expect(pickProblem(pick({ qty: 800, overrideReason: "Bulk deal" }), suppliers)).toBeNull();
  });
});

describe("draftPos", () => {
  it("refuses nothing ticked", () => expect(draftPos([], ctx())).toEqual({ ok: false, error: "Tick at least one line to buy." }));

  it("checks every line before building", () => {
    const r = draftPos([pick(), pick({ materialCode: "FAB-2", qty: 5 })], ctx());
    expect(r).toEqual({ ok: false, error: "Say why you changed FAB-2." });
  });

  it("groups by supplier and by location in ticked order", () => {
    const r = draftPos(
      [
        pick({ supplierId: "s2", defaultSupplierId: "s2", materialId: "m2" }),
        pick(),
        pick({ materialId: "m3", materialCode: "FAB-3", locationId: "loc-b" }),
        pick({ materialId: "m4", materialCode: "FAB-4", supplierId: "s2", defaultSupplierId: "s2" }),
      ],
      ctx(),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.orders.map((o) => [o.supplierId, o.deliverToId, o.lines.length])).toEqual([
      ["s2", "loc-a", 2],
      ["s1", "loc-a", 1],
      ["s1", "loc-b", 1],
    ]);
  });

  it("builds the line, notes, history and purpose", () => {
    const priceLists = [{ id: "p", createdAt: "", updatedAt: "", supplierId: "s1", materialId: "m1", rate: 42, currency: "INR", validFrom: "2026-01-01" }] as PriceListEntry[];
    const r = draftPos([pick({ qty: 800, overrideReason: "Bulk deal" })], ctx({ priceLists }));
    if (!r.ok) throw new Error(r.error);
    const o = r.orders[0];
    expect(o).toMatchObject({ status: "draft", companyId: "co-in", currency: "INR", fxRate: 1, paymentTerms: "Net 30", purpose: "Suggested buys, 2026-12-18", ownerId: "u1" });
    expect(o.lines[0]).toMatchObject({ materialId: "m1", qty: 800, uom: "kg", rate: 42, taxPct: 5, tolerancePct: 5, dueDate: "2027-01-08", receivedQty: 0, invoicedQty: 0 });
    expect(o.lines[0].id).toBeTruthy();
    expect(o.notes).toBe("FAB-1: Below min Changed from 760 to 800 kg: Bulk deal.");
    expect(o.history).toEqual([{ at: "2026-12-18T10:00:00.000Z", by: "Asha", text: "Created from Suggested buys (1 line)." }]);
  });

  it("honours leadDays and falls back to the last PO rate, then 0 with a note", () => {
    const pos = [{ supplierId: "s1", status: "sent", orderDate: "2026-11-01", lines: [{ materialId: "m1", rate: 30 }] }] as PurchaseOrder[];
    const a = draftPos([pick()], ctx({ pos, leadDays: 7 }));
    if (!a.ok) throw new Error(a.error);
    expect(a.orders[0].lines[0]).toMatchObject({ rate: 30, dueDate: "2026-12-25" });
    const b = draftPos([pick()], ctx());
    if (!b.ok) throw new Error(b.error);
    expect(b.orders[0].lines[0].rate).toBe(0);
    expect(b.orders[0].notes).toContain("No agreed price; set it on the PO.");
  });

  it("turns the chosen supplier's last rate per metre into a rate per kilo", () => {
    const pos = [{ supplierId: "s2", status: "sent", orderDate: "2026-11-01", lines: [{ materialId: "m1", rate: 312, uom: "m" }] }] as PurchaseOrder[];
    const r = draftPos([pick({ supplierId: "s2", overrideReason: "Cheaper" })], ctx({ pos, materials: [{ id: "m1", uom: "kg", mPerKg: 4.6 }] }));
    if (!r.ok) throw new Error(r.error);
    expect(r.orders[0].lines[0].rate).toBe(1435.2);
  });

  it("uses the latest rate for a foreign supplier and refuses when missing", () => {
    const p = pick({ supplierId: "s4", defaultSupplierId: "s4" });
    expect(draftPos([p], ctx())).toEqual({ ok: false, error: "There is no exchange rate for EUR yet; add one before buying from Name s4." });
    const fx = [
      { id: "f1", date: "2026-12-01", from: "EUR", to: "INR", rate: 90 },
      { id: "f2", date: "2026-12-10", from: "EUR", to: "INR", rate: 95 },
    ] as FxRate[];
    const r = draftPos([p], ctx({ fx }));
    if (!r.ok) throw new Error(r.error);
    expect(r.orders[0]).toMatchObject({ currency: "EUR", fxRate: 95 });
  });

  it("notes a changed supplier", () => {
    const r = draftPos([pick({ supplierId: "s2", overrideReason: "Cheaper" })], ctx());
    if (!r.ok) throw new Error(r.error);
    expect(r.orders[0].notes).toContain("Supplier changed from Name s1 to Name s2: Cheaper.");
  });

  it("passes PurchaseOrderSchema once id and number are filled", () => {
    const r = draftPos([pick(), pick({ materialId: "m2", materialCode: "FAB-2", uom: "pcs", suggestedQty: 3, qty: 3 })], ctx());
    if (!r.ok) throw new Error(r.error);
    for (const o of r.orders) {
      const parsed = PurchaseOrderSchema.safeParse({ ...o, id: "po1", number: "PO-1", createdAt: "x", updatedAt: "x" });
      expect(parsed.success).toBe(true);
    }
  });
});

describe("draftPos below the smallest order", () => {
  const notes = (over: Partial<PickedBuy>) => {
    const priceLists = [{ supplierId: "s1", materialId: "m1", rate: 10, currency: "INR", validFrom: "2026-01-01", moq: 500.5 } as PriceListEntry];
    const r = draftPos([pick(over)], ctx({ priceLists }));
    return r.ok ? r.orders[0].notes : r.error;
  };
  it("says so in the note", () => expect(notes({ qty: 300, overrideReason: "Trial" })).toContain(": Trial. Below the supplier's smallest order of 500.5 kg."));
  it("counts pieces whole", () => expect(notes({ uom: "pcs", qty: 500, suggestedQty: 500 })).toContain("smallest order of 501 pcs."));
  it("says nothing at or above it", () => expect(notes({ qty: 760 })).not.toContain("Below the supplier"));
});
