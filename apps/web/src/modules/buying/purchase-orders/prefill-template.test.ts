import type { PoTemplate } from "@enzi/domain/procurement/po-template";
import { describe, expect, it } from "vitest";
import { prefillFromTemplate } from "./prefill";

const t: PoTemplate = {
  id: "t1", createdAt: "x", updatedAt: "x", name: "Jersey restock — Shree", supplierId: "sup-shree", companyId: "co-sg", currency: "USD",
  lines: [
    { id: "a", materialId: "m1", qty: 10, uom: "kg", rate: 3.5 },
    { id: "b", materialId: "m2", qty: 5, uom: "m" },
  ],
  notes: "Check the lot", status: "approved", history: [],
};

describe("prefillFromTemplate", () => {
  it("carries supplier, company, currency, lines and rates", () => {
    const p = prefillFromTemplate(t, { fxRate: 83.6, paymentTerms: "Net 45 days" });
    expect(p).toMatchObject({ companyId: "co-sg", supplierId: "sup-shree", currency: "USD", fxRate: 83.6, paymentTerms: "Net 45 days", purpose: t.name, notes: "Check the lot", skipped: 0 });
    expect(p.lines).toEqual([
      { materialId: "m1", qty: 10, uom: "kg", rate: 3.5, dueDate: "" },
      { materialId: "m2", qty: 5, uom: "m", rate: undefined, dueDate: "" },
    ]);
  });
  it("works without a supplier and without options", () => {
    const p = prefillFromTemplate({ ...t, supplierId: undefined });
    expect(p.supplierId).toBeUndefined();
    expect(p.fxRate).toBeUndefined();
  });
});
