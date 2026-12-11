// S4.2.7 edges: Receipt.arrivalId (optional, empty refused), postReceipt keeps it, and arrivalStatus follows posted receipts only.
import { describe, expect, it } from "vitest";
import { arrivalStatus } from "../warehouse/arrival";
import type { PurchaseOrder } from "./purchase-order";
import { postReceipt, ReceiptSchema, type Receipt } from "./receipt";

const base: Receipt = {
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
  lines: [{ poLineId: "a", materialId: "mat-1", uom: "m", qty: 10, qc: "awaiting-inspection" }],
  history: [],
};

const po: PurchaseOrder = {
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
  lines: [{ id: "a", materialId: "mat-1", qty: 1000, uom: "m", rate: 10, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-20", receivedQty: 0, invoicedQty: 0 }],
  charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
  notes: "",
  history: [],
};

describe("ReceiptSchema arrivalId edges", () => {
  it("an old receipt with no arrivalId key parses and stays without one", () => {
    const parsed = ReceiptSchema.parse(base);
    expect("arrivalId" in parsed).toBe(false);
  });

  it("an explicit undefined arrivalId parses", () => {
    expect(ReceiptSchema.safeParse({ ...base, arrivalId: undefined }).success).toBe(true);
  });

  it.each([
    ["empty string", ""],
    ["null", null],
    ["a number", 1],
    ["an object", { id: "arr-1" }],
  ])("refuses %s", (_n, v) => {
    expect(ReceiptSchema.safeParse({ ...base, arrivalId: v }).success).toBe(false);
  });

  it("a one-character id is the lower limit and parses", () => {
    expect(ReceiptSchema.safeParse({ ...base, arrivalId: "a" }).success).toBe(true);
  });

  // Records current behaviour: the schema does not trim, so a whitespace-only id parses. The form only ever writes ids it
  // found in the arrivals list, so this is not reachable from the UI.
  it("a whitespace-only id is not trimmed and parses (recorded)", () => {
    const r = ReceiptSchema.safeParse({ ...base, arrivalId: " " });
    expect(r.success).toBe(true);
    expect(r.success && r.data.arrivalId).toBe(" ");
  });
});

describe("postReceipt keeps the arrival", () => {
  it("the posted receipt still points at the same arrival", () => {
    const out = postReceipt({ ...base, arrivalId: "arr-1" }, po, { id: "u", name: "Rajesh Patil", role: "warehouse" }, "2026-12-11T10:00:00.000Z");
    expect(out.receipt.status).toBe("posted");
    expect(out.receipt.arrivalId).toBe("arr-1");
  });

  it("a receipt without an arrival posts without adding one", () => {
    const out = postReceipt(base, po, { id: "u", name: "Rajesh Patil", role: "warehouse" }, "2026-12-11T10:00:00.000Z");
    expect("arrivalId" in out.receipt).toBe(false);
  });
});

describe("arrivalStatus from receipts", () => {
  const a = { id: "arr-1" };
  it("no receipts at all: arrived", () => {
    expect(arrivalStatus(a, [])).toBe("arrived");
  });

  it("old receipts without arrivalId never mark an arrival received", () => {
    expect(arrivalStatus(a, [{ status: "posted" }, { status: "posted", arrivalId: undefined }])).toBe("arrived");
  });

  it("a draft does not count; posting it does", () => {
    expect(arrivalStatus(a, [{ arrivalId: "arr-1", status: "draft" }])).toBe("arrived");
    expect(arrivalStatus(a, [{ arrivalId: "arr-1", status: "posted" }])).toBe("received");
  });

  it("two receipts for one arrival: received as soon as one is posted, and stays received with both posted", () => {
    expect(arrivalStatus(a, [{ arrivalId: "arr-1", status: "draft" }, { arrivalId: "arr-1", status: "posted" }])).toBe("received");
    expect(arrivalStatus(a, [{ arrivalId: "arr-1", status: "posted" }, { arrivalId: "arr-1", status: "posted" }])).toBe("received");
  });

  it("a posted receipt for another arrival, or a near-miss id, does not count", () => {
    expect(arrivalStatus(a, [{ arrivalId: "arr-2", status: "posted" }])).toBe("arrived");
    expect(arrivalStatus(a, [{ arrivalId: "ARR-1", status: "posted" }, { arrivalId: "arr-1 ", status: "posted" }])).toBe("arrived");
  });
});
