import { describe, expect, it } from "vitest";
import type { PoLine, PurchaseOrder } from "./purchase-order";
import { postReceipt, receiptLinesFromPo, receiptProblems, ReceiptSchema, supplierOrderLines, type Receipt } from "./receipt";

const line = (id: string, over: Partial<PoLine> = {}): PoLine => ({
  id,
  materialId: "mat-1",
  qty: 1000,
  uom: "m",
  rate: 10,
  taxPct: 0,
  tolerancePct: 5,
  dueDate: "2026-12-20",
  receivedQty: 0,
  invoicedQty: 0,
  ...over,
});

const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "po1",
  createdAt: "t",
  updatedAt: "t",
  number: "PO-IN-000001",
  status: "shipped",
  companyId: "co-in",
  supplierId: "sup-shree",
  deliverToId: "loc-kavya",
  currency: "INR",
  fxRate: 1,
  paymentTerms: "",
  purpose: "",
  ownerId: "usr-aditi",
  orderDate: "2026-12-01",
  lines: [line("a"), line("b", { qty: 500 })],
  charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
  notes: "",
  history: [],
  ...over,
});

const receipt = (qtys: [number, number], over: Partial<Receipt> = {}): Receipt => ({
  id: "r1",
  createdAt: "t",
  updatedAt: "t",
  number: "GRN-000001",
  status: "draft",
  poId: "po1",
  locationId: "loc-kavya",
  receivedOn: "2026-12-10",
  receivedBy: "Rajesh Patil",
  notes: "",
  lines: [
    { poLineId: "a", materialId: "mat-1", uom: "m", qty: qtys[0], qc: "awaiting-inspection" },
    { poLineId: "b", materialId: "mat-1", uom: "m", qty: qtys[1], qc: "awaiting-inspection" },
  ],
  history: [],
  ...over,
});

const warehouse = { id: "u", name: "Rajesh Patil", role: "warehouse" as const };
const AT = "2026-12-10T12:00:00.000Z";

describe("receiptLinesFromPo", () => {
  it("prefills remaining quantity, skips full lines, starts awaiting inspection", () => {
    const lines = receiptLinesFromPo(po({ lines: [line("a", { receivedQty: 400 }), line("b", { qty: 500, receivedQty: 500 })] }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ poLineId: "a", qty: 600, qc: "awaiting-inspection" });
  });
});

describe("postReceipt", () => {
  it("adds received qty and moves the PO to partly received", () => {
    const out = postReceipt(receipt([800, 500]), po(), warehouse, AT);
    expect(out.po.lines.map((l) => l.receivedQty)).toEqual([800, 500]);
    expect(out.po.status).toBe("partly-received");
    expect(out.receipt.status).toBe("posted");
    expect(out.po.history[0].text).toContain("GRN-000001 posted");
    expect(out.receipt.history[0].by).toBe("Rajesh Patil");
  });
  it("moves the PO to received when every line is complete, and accumulates across receipts", () => {
    const first = postReceipt(receipt([400, 500]), po(), warehouse, AT);
    const second = postReceipt(receipt([600, 0]), first.po, warehouse, AT);
    expect(second.po.lines[0].receivedQty).toBe(1000);
    expect(second.po.status).toBe("received");
  });
  it("accepts a delivery at the tolerance limit and refuses above it", () => {
    expect(postReceipt(receipt([1050, 500]), po(), warehouse, AT).po.status).toBe("received");
    expect(() => postReceipt(receipt([1051, 500]), po(), warehouse, AT)).toThrow(/more than/);
    const partly = po({ status: "partly-received", lines: [line("a", { receivedQty: 900 }), line("b", { qty: 500 })] });
    expect(receiptProblems(receipt([151, 0]), partly, warehouse)).toHaveLength(1);
  });
  it("refuses an empty, already posted, or wrong-status receipt", () => {
    expect(receiptProblems(receipt([0, 0]), po(), warehouse)).toHaveLength(1);
    expect(receiptProblems(receipt([1, 0], { status: "posted" }), po(), warehouse)).toHaveLength(1);
    expect(receiptProblems(receipt([1, 0]), po({ status: "draft" }), warehouse)).toHaveLength(1);
    expect(receiptProblems(receipt([1, 0]), po(), { role: "designer" })).toHaveLength(1);
  });
});

describe("ReceiptSchema arrivalId", () => {
  it("parses with and without an arrival, and rejects an empty one", () => {
    const r = receipt([1, 1]);
    expect(ReceiptSchema.safeParse(r).success).toBe(true);
    expect(ReceiptSchema.safeParse({ ...r, arrivalId: "arr-1" }).success).toBe(true);
    expect(ReceiptSchema.safeParse({ ...r, arrivalId: "" }).success).toBe(false);
  });
});

describe("ReceiptSchema", () => {
  it("needs a location and a date", () => {
    expect(ReceiptSchema.safeParse(receipt([1, 1])).success).toBe(true);
    expect(ReceiptSchema.safeParse(receipt([1, 1], { locationId: "" })).success).toBe(false);
  });
});

describe("supplierOrderLines", () => {
  it("uses the date of the last posted receipt, ignores drafts, and values the line in rupees", () => {
    const p = po({ fxRate: 2, lines: [line("a", { receivedQty: 1000 }), line("b", { qty: 500 })] });
    const lines = supplierOrderLines(
      [p],
      [
        receipt([600, 0], { status: "posted", receivedOn: "2026-12-02" }),
        receipt([400, 0], { id: "r2", status: "posted", receivedOn: "2026-12-05" }),
        receipt([1, 0], { id: "r3", status: "draft", receivedOn: "2026-12-09" }),
      ],
    );
    expect(lines[0]).toEqual({ dueDate: "2026-12-20", receivedAt: "2026-12-05", orderedQty: 1000, receivedQty: 1000, valueInr: 20000 });
    expect(lines[1].receivedAt).toBeNull();
  });
});
