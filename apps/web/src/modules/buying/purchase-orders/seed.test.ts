import { describe, expect, it } from "vitest";
import pos from "@/src/data/seed/buying/purchase-orders.json";
import receipts from "@/src/data/seed/buying/receipts.json";
import companies from "@/src/data/seed/companies.json";
import locations from "@/src/data/seed/locations.json";
import materials from "@/src/data/seed/materials.json";
import suppliers from "@/src/data/seed/suppliers.json";
import { PO_STATUSES, PurchaseOrderSchema } from "@enzi/domain/procurement/purchase-order";
import { ReceiptSchema } from "@enzi/domain/procurement/receipt";

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };

describe("buying seed", () => {
  it("has about thirty valid purchase orders across every status, both companies and three currencies", () => {
    expect(pos.length).toBeGreaterThanOrEqual(30);
    for (const p of pos) {
      const r = PurchaseOrderSchema.safeParse({ ...p, ...stamp });
      expect(r.success, `${p.number}: ${JSON.stringify(r.error?.issues)}`).toBe(true);
    }
    expect(new Set(pos.map((p) => p.number)).size).toBe(pos.length);
    expect(new Set(pos.map((p) => p.status))).toEqual(new Set(PO_STATUSES));
    expect(new Set(pos.map((p) => p.companyId))).toEqual(new Set(["co-in", "co-sg"]));
    expect(new Set(pos.map((p) => p.currency))).toEqual(new Set(["INR", "USD", "EUR"]));
  });

  it("points only at records that exist", () => {
    const ids = (rows: { id: string }[]) => new Set(rows.map((r) => r.id));
    for (const p of pos) {
      expect(ids(suppliers).has(p.supplierId)).toBe(true);
      expect(ids(companies).has(p.companyId)).toBe(true);
      expect(ids(locations).has(p.deliverToId)).toBe(true);
      for (const l of p.lines) expect(ids(materials).has(l.materialId)).toBe(true);
    }
  });

  it("holds PO-IN-000212 as in the design: 1,080 of 1,200 m received, 1,200 m invoiced", () => {
    const p = pos.find((x) => x.number === "PO-IN-000212")!;
    expect(p.status).toBe("partly-received");
    expect(p.lines[0]).toMatchObject({ materialId: "mat-jer-ember", qty: 1200, receivedQty: 1080, invoicedQty: 1200, rate: 312, uom: "m" });
  });

  it("has receipts that add up to what each order says it received", () => {
    for (const r of receipts) {
      const res = ReceiptSchema.safeParse({ ...r, ...stamp });
      expect(res.success, `${r.number}: ${JSON.stringify(res.error?.issues)}`).toBe(true);
    }
    for (const p of pos) {
      for (const l of p.lines) {
        const got = receipts
          .filter((r) => r.status === "posted" && r.poId === p.id)
          .flatMap((r) => r.lines)
          .filter((rl) => rl.poLineId === l.id)
          .reduce((s, rl) => s + rl.qty, 0);
        expect(got, `${p.number} ${l.id}`).toBe(l.receivedQty);
      }
    }
    expect(receipts.some((r) => r.status === "draft")).toBe(true);
  });
});
