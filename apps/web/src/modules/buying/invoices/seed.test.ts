import { describe, expect, it } from "vitest";
import { invoicedByLine, matchInvoice, SupplierInvoiceSchema } from "@enzi/domain/procurement/supplier-invoice";
import invoices from "@/src/data/seed/buying/invoices.json";
import pos from "@/src/data/seed/buying/purchase-orders.json";

const stamp = { createdAt: "t", updatedAt: "t" };

describe("invoice seed", () => {
  it("has valid invoices across every status, with unique numbers", () => {
    for (const i of invoices) {
      const r = SupplierInvoiceSchema.safeParse({ ...i, ...stamp });
      expect(r.success, `${i.number}: ${JSON.stringify(r.error?.issues)}`).toBe(true);
    }
    expect(new Set(invoices.map((i) => i.number)).size).toBe(invoices.length);
    expect(new Set(invoices.map((i) => i.status))).toEqual(new Set(["draft", "matched", "difference", "approved", "paid", "on-hold"]));
  });

  it("agrees with the orders: each line's invoiced quantity is what its invoices bill", () => {
    for (const p of pos) {
      const billed = invoicedByLine(invoices.filter((i) => i.poId === p.id) as never);
      for (const l of p.lines) expect(billed[l.id] ?? 0, `${p.number} ${l.id}`).toBe(l.invoicedQty);
    }
  });

  it("states matched and difference agree with the three-way match", () => {
    for (const i of invoices.filter((x) => x.status === "matched" || x.status === "difference")) {
      const po = pos.find((p) => p.id === i.poId)!;
      const others = invoices.filter((o) => o.poId === i.poId);
      expect(matchInvoice(po as never, i as never, others as never).status, i.number).toBe(i.status);
    }
  });

  it("holds the design invoice ST-2291: 1,200 m billed against 1,080 m received", () => {
    const i = invoices.find((x) => x.supplierRef === "ST-2291")!;
    expect(i).toMatchObject({ poId: "po-in-000212", status: "difference" });
    expect(i.lines[0]).toMatchObject({ qty: 1200, rate: 312 });
  });
});
