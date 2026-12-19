import { describe, expect, it } from "vitest";
import type { FxRate, Supplier } from "../masters";
import type { ApprovalRule } from "./approvals";
import { billWithoutPo, type BillDeps, type BillInput } from "./service-bill";

const AT = "2026-12-10T10:00:00.000Z";
const who = (role: string) => ({ id: `u-${role}`, name: role, role }) as never;
const SUP = { id: "sup-packcraft", name: "PackCraft Bhiwandi", currency: "INR", paymentTerms: "Net 30 days", status: "active", country: "India", msme: "small" } as unknown as Supplier;
const rule = { id: "r", createdAt: "t", updatedAt: "t", document: "po", name: "r", minValueInr: 200000, levels: ["founder"], active: true } as ApprovalRule;
const mats = {
  "mat-svc-pack-design": { kind: "service", name: "Packaging design", expenseAccount: "6410", uom: "pcs" },
  "mat-bare": { kind: "service", name: "Courier", expenseAccount: undefined, uom: "pcs" },
  "mat-fab": { kind: "fabric", name: "Jersey", expenseAccount: undefined, uom: "kg" },
} as const;
const deps = (over: Partial<BillDeps> = {}): BillDeps => ({
  rules: [rule],
  materialOf: (id) => (mats as unknown as Record<string, ReturnType<BillDeps["materialOf"]>>)[id],
  existingInvoices: [],
  poNumbers: ["PO-IN-000211"],
  invoiceNumbers: ["INV-000012"],
  rates: [] as FxRate[],
  today: "2026-12-10",
  ...over,
});
const input = (over: Partial<BillInput> = {}): BillInput => ({
  companyId: "co-in", supplier: SUP, supplierRef: "PC/2627/0412", billDate: "2026-12-09", dueDate: "2027-01-08", deliverToId: "loc-hq",
  lines: [{ materialId: "mat-svc-pack-design", qty: 1, rate: 60000, taxPct: 18 }], ...over,
});
const run = (i = input(), d = deps(), role = "sourcing") => billWithoutPo(i, { user: who(role), at: AT }, d);
const error = (r: ReturnType<typeof run>) => (r.ok ? "ok" : r.error);

describe("billWithoutPo", () => {
  it("builds the done service record and its matched invoice", () => {
    const r = run();
    if (!r.ok) throw new Error(r.error);
    expect(r.po).toMatchObject({ kind: "service", status: "received", number: "PO-IN-000212", purpose: "Bill PC/2627/0412", orderDate: "2026-12-09", deliverToId: "loc-hq", paymentTerms: "Net 30 days", approvedTotalInr: 70800, fxRate: 1 });
    expect(r.po.lines[0]).toMatchObject({ qty: 1, receivedQty: 1, invoicedQty: 1, tolerancePct: 0, dueDate: "2026-12-09", accountCode: "6410", uom: "pcs" });
    expect(r.po.charges).toEqual({ freight: 0, insurance: 0, duty: 0, other: 0 });
    expect(r.po.history[0]!.text).toBe("Recorded from bill PC/2627/0412 without a purchase order");
    expect(r.invoice).toMatchObject({ number: "INV-000013", status: "matched", supplierRef: "PC/2627/0412", invoiceDate: "2026-12-09", dueDate: "2027-01-08" });
    expect(r.invoice.lines).toEqual([{ poLineId: r.po.lines[0]!.id, materialId: "mat-svc-pack-design", uom: "pcs", qty: 1, rate: 60000 }]);
    expect(r.invoice.history[0]!.text).toBe("sourcing recorded the bill PC/2627/0412 without a purchase order.");
  });

  it("allows 1,69,400 and refuses 1,69,500 with the approval sentence", () => {
    expect(run(input({ lines: [{ materialId: "mat-svc-pack-design", qty: 1, rate: 169400, taxPct: 18 }] })).ok).toBe(true);
    expect(error(run(input({ lines: [{ materialId: "mat-svc-pack-design", qty: 1, rate: 169500, taxPct: 18 }] })))).toBe(
      "This bill comes to ₹2,00,010 with GST, which needs approval (founder). Raise a service order and send it for approval instead.",
    );
  });

  it("refuses the wrong role and an on-hold supplier", () => {
    expect(error(run(input(), deps(), "designer"))).toBe("Only sourcing, finance or the founder can record a bill.");
    expect(error(run(input({ supplier: { ...SUP, status: "on-hold" } })))).toBe("PackCraft Bhiwandi is on hold, so no new bill can be recorded.");
  });

  it("refuses a missing or duplicate supplier reference in any case", () => {
    expect(error(run(input({ supplierRef: "  " })))).toBe("Enter the number on the supplier's invoice");
    const existing = [{ supplierId: "sup-packcraft", supplierRef: "pc/2627/0412" }];
    expect(error(run(input(), deps({ existingInvoices: existing })))).toBe("This supplier invoice number is already recorded.");
    expect(run(input(), deps({ existingInvoices: [{ supplierId: "other", supplierRef: "PC/2627/0412" }] })).ok).toBe(true);
  });

  it("refuses a future bill date and a due date before the bill date", () => {
    expect(error(run(input({ billDate: "2026-12-11", dueDate: "2027-01-10" })))).toBe("A bill cannot be dated after today.");
    expect(error(run(input({ dueDate: "2026-12-08" })))).toBe("The due date cannot be before the bill date.");
  });

  it("refuses an MSME due date past 45 days from the bill date", () => {
    expect(run(input({ dueDate: "2027-01-23" })).ok).toBe(true);
    expect(error(run(input({ dueDate: "2027-01-24" })))).toMatch(/MSME/);
  });

  it("refuses lines: none, no service, wrong kind, no account, zero qty, zero rate", () => {
    expect(error(run(input({ lines: [] })))).toBe("Add at least one line");
    expect(error(run(input({ lines: [{ materialId: "", qty: 1, rate: 5, taxPct: 18 }] })))).toBe("Choose a service.");
    expect(error(run(input({ lines: [{ materialId: "mat-fab", qty: 1, rate: 5, taxPct: 18 }] })))).toBe("Jersey is not a service; a service order only takes services.");
    expect(error(run(input({ lines: [{ materialId: "mat-bare", qty: 1, rate: 5, taxPct: 18 }] })))).toBe("Courier has no expense account. Set one on the service first.");
    expect(error(run(input({ lines: [{ materialId: "mat-svc-pack-design", qty: 0, rate: 5, taxPct: 18 }] })))).toBe("Enter a quantity above zero");
    expect(error(run(input({ lines: [{ materialId: "mat-svc-pack-design", qty: 1, rate: 0, taxPct: 18 }] })))).toBe("Enter a rate above zero.");
  });

  it("needs a rate to rupees for a foreign supplier, and numbers SG orders PO-SG", () => {
    const sg = { ...SUP, currency: "SGD", msme: undefined } as unknown as Supplier;
    expect(error(run(input({ supplier: sg })))).toBe("Add the SGD→INR rate first.");
    const rates = [{ from: "SGD", to: "INR", date: "2026-12-01", rate: 62 }] as FxRate[];
    const r = run(input({ supplier: sg, companyId: "co-sg", lines: [{ materialId: "mat-svc-pack-design", qty: 1, rate: 100, taxPct: 0 }] }), deps({ rates, poNumbers: ["PO-SG-000003"] }));
    if (!r.ok) throw new Error(r.error);
    expect(r.po).toMatchObject({ number: "PO-SG-000004", currency: "SGD", fxRate: 62, approvedTotalInr: 6200 });
  });
});
