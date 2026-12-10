import type { PoLine, PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import type { Receipt } from "@enzi/domain/procurement/receipt";
import {
  filterPos,
  inRange,
  invoiceRegister,
  latePos,
  poStatusSummary,
  receiptRegister,
  spendByKind,
  spendBySupplier,
  supplierRows,
  type ReportFilter,
} from "./aggregate";

const line = (o: Partial<PoLine> = {}): PoLine => ({
  id: "l1", materialId: "m1", qty: 100, uom: "m", rate: 10, taxPct: 0, tolerancePct: 5,
  dueDate: "2026-06-30", receivedQty: 0, invoicedQty: 0, ...o,
});
const po = (o: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "p1", createdAt: "", updatedAt: "", number: "PO-IN-000001", status: "confirmed", companyId: "co-in",
  supplierId: "s1", deliverToId: "loc", currency: "INR", fxRate: 1, paymentTerms: "", purpose: "", ownerId: "u1",
  orderDate: "2026-03-10", lines: [line()], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...o,
});
const rc = (o: Partial<Receipt> = {}): Receipt => ({
  id: "r1", createdAt: "", updatedAt: "", number: "GRN-1", status: "posted", poId: "p1", locationId: "loc",
  receivedOn: "2026-05-01", receivedBy: "Rajesh", notes: "", lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, qc: "passed" }],
  history: [], ...o,
});
const F: ReportFilter = { from: "2026-01-01", to: "2026-12-31", companyId: "" };

describe("inRange and filterPos", () => {
  it("includes both boundary dates and excludes the days outside", () => {
    expect(inRange("2026-01-01", "2026-01-01", "2026-12-31")).toBe(true);
    expect(inRange("2026-12-31", "2026-01-01", "2026-12-31")).toBe(true);
    expect(inRange("2025-12-31", "2026-01-01", "2026-12-31")).toBe(false);
    expect(inRange("2027-01-01", "2026-01-01", "2026-12-31")).toBe(false);
  });
  it("filters by order date and company", () => {
    const pos = [po({ id: "a", orderDate: "2026-01-01" }), po({ id: "b", orderDate: "2025-12-31" }), po({ id: "c", companyId: "co-sg" })];
    expect(filterPos(pos, F).map((p) => p.id)).toEqual(["a", "c"]);
    expect(filterPos(pos, { ...F, companyId: "co-sg" }).map((p) => p.id)).toEqual(["c"]);
  });
  it("handles no orders", () => expect(filterPos([], F)).toEqual([]));
});

describe("poStatusSummary", () => {
  it("has a zero row for every status when empty", () => {
    const rows = poStatusSummary([]);
    expect(rows).toHaveLength(11);
    expect(rows.every((r) => r.count === 0 && r.valueInr === 0)).toBe(true);
  });
  it("counts and values by status in rupees using the order's rate", () => {
    const rows = poStatusSummary([po(), po({ id: "b", currency: "USD", fxRate: 80 }), po({ id: "c", status: "draft" })]);
    expect(rows.find((r) => r.status === "confirmed")).toEqual({ status: "confirmed", count: 2, valueInr: 1000 + 80000 });
    expect(rows.find((r) => r.status === "draft")?.count).toBe(1);
  });
});

describe("latePos", () => {
  it("lists live orders with an overdue open line, worst first, with days late", () => {
    const rows = latePos(
      [
        po({ id: "a", number: "A", lines: [line({ dueDate: "2026-07-05" })] }),
        po({ id: "b", number: "B", lines: [line({ dueDate: "2026-06-20" })] }),
        po({ id: "c", number: "C", lines: [line({ dueDate: "2026-06-20", receivedQty: 100 })] }),
        po({ id: "d", number: "D", status: "draft", lines: [line({ dueDate: "2026-01-01" })] }),
        po({ id: "e", number: "E", lines: [line({ dueDate: "2026-07-10" })] }),
      ],
      "2026-07-10",
      "",
    );
    expect(rows.map((r) => [r.po.number, r.daysLate])).toEqual([["B", 20], ["A", 5]]);
  });
  it("applies the company filter and handles empty input", () => {
    const p = po({ lines: [line({ dueDate: "2026-01-01" })] });
    expect(latePos([p], "2026-07-10", "co-sg")).toEqual([]);
    expect(latePos([], "2026-07-10", "")).toEqual([]);
  });
});

describe("receiptRegister", () => {
  const pos = [po(), po({ id: "p2", companyId: "co-sg" })];
  it("keeps posted receipts in range, newest first, boundaries inclusive", () => {
    const rows = receiptRegister(
      [rc({ id: "1", number: "G1", receivedOn: "2026-01-01" }), rc({ id: "2", number: "G2", receivedOn: "2026-12-31" }), rc({ id: "3", number: "G3", receivedOn: "2025-12-31" }), rc({ id: "4", number: "G4", status: "draft" })],
      pos,
      F,
    );
    expect(rows.map((r) => r.receipt.number)).toEqual(["G2", "G1"]);
  });
  it("filters by the company of the receipt's order", () => {
    const rows = receiptRegister([rc({ id: "1" }), rc({ id: "2", poId: "p2" })], pos, { ...F, companyId: "co-sg" });
    expect(rows.map((r) => r.receipt.id)).toEqual(["2"]);
  });
  it("is empty with no receipts", () => expect(receiptRegister([], pos, F)).toEqual([]));
});

describe("supplierRows", () => {
  it("is empty with no orders", () => expect(supplierRows([], [], "2026-07-01")).toEqual([]));
  it("measures on-time, short and spend per supplier, ignoring drafts and cancelled orders", () => {
    const rows = supplierRows(
      [
        po({ lines: [line({ receivedQty: 100 })] }),
        po({ id: "p2", lines: [line({ id: "l2", dueDate: "2026-04-01", receivedQty: 80 })] }),
        po({ id: "p3", status: "cancelled" }),
        po({ id: "p4", status: "draft" }),
      ],
      [rc(), rc({ id: "r2", poId: "p2", receivedOn: "2026-04-10", lines: [{ poLineId: "l2", materialId: "m1", uom: "m", qty: 80, qc: "passed" }] })],
      "2026-07-01",
    );
    expect(rows).toEqual([{ supplierId: "s1", orders: 2, onTimePct: 50, shortPct: 10, spendInr: 2000 }]);
  });
  it("does not hold an order that is not yet due against the supplier", () => {
    const rows = supplierRows([po({ lines: [line({ dueDate: "2026-09-01" })] })], [], "2026-07-01");
    expect(rows[0]).toMatchObject({ orders: 1, onTimePct: null, shortPct: null });
  });
});

describe("spend", () => {
  const pos = [
    po({ lines: [line({ taxPct: 10 })], charges: { freight: 100, insurance: 0, duty: 0, other: 0 } }),
    po({ id: "b", supplierId: "s2", currency: "USD", fxRate: 80, lines: [line({ materialId: "m2", qty: 1, rate: 5 })] }),
    po({ id: "c", status: "cancelled" }),
    po({ id: "d", status: "draft" }),
  ];
  it("by supplier: totals with charges, converted at the order's rate, cancelled and draft excluded, largest first", () => {
    expect(spendBySupplier(pos)).toEqual([{ key: "s1", spendInr: 1200 }, { key: "s2", spendInr: 400 }]);
  });
  it("by kind: line value plus tax in rupees, unknown materials grouped", () => {
    const kinds: Record<string, "fabric" | "trim"> = { m1: "fabric", m2: "trim" };
    expect(spendByKind(pos, (id) => (kinds[id] ? { kind: kinds[id] } : undefined))).toEqual([
      { key: "fabric", spendInr: 1100 },
      { key: "trim", spendInr: 400 },
    ]);
    expect(spendByKind(pos, () => undefined)).toEqual([{ key: "unknown", spendInr: 1500 }]);
  });
  it("is empty with no orders", () => {
    expect(spendBySupplier([])).toEqual([]);
    expect(spendByKind([], () => undefined)).toEqual([]);
  });
});

describe("invoiceRegister", () => {
  const inv = (o: Partial<SupplierInvoice> = {}): SupplierInvoice => ({
    id: "i1", createdAt: "", updatedAt: "", number: "INV-1", supplierRef: "S-1", poId: "p1", supplierId: "s1",
    invoiceDate: "2026-05-01", dueDate: "2026-06-01", status: "matched",
    lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, rate: 10 }], history: [], ...o,
  });
  const received = [po({ lines: [line({ receivedQty: 100 })] }), po({ id: "p2", companyId: "co-sg", currency: "USD", fxRate: 80, lines: [line({ receivedQty: 100 })] })];

  it("is empty with no invoices", () => expect(invoiceRegister([], received, F)).toEqual([]));
  it("bills at the order's rate to rupees, with no difference when it matches", () => {
    expect(invoiceRegister([inv(), inv({ id: "i2", number: "INV-2", poId: "p2" })], received, F).map((r) => [r.invoice.id, r.billedInr, r.differenceInr])).toEqual([
      ["i2", 80000, 0],
      ["i1", 1000, 0],
    ]);
  });
  it("shows an over-billed rate as a difference in rupees", () => {
    const r = invoiceRegister([inv({ lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, rate: 12 }] })], received, F);
    expect(r[0]).toMatchObject({ billedInr: 1200, differenceInr: 200 });
  });
  it("keeps invoice dates inclusive at both ends and applies the company filter", () => {
    const list = [inv({ id: "a", invoiceDate: "2026-01-01" }), inv({ id: "b", invoiceDate: "2026-12-31" }), inv({ id: "c", invoiceDate: "2025-12-31" }), inv({ id: "d", poId: "p2", number: "INV-4" })];
    expect(invoiceRegister(list, received, F).map((r) => r.invoice.id).sort()).toEqual(["a", "b", "d"]);
    expect(invoiceRegister(list, received, { ...F, companyId: "co-sg" }).map((r) => r.invoice.id)).toEqual(["d"]);
  });
});
