import { describe, expect, it } from "vitest";

import type { Tds } from "../finance/tds";
import { approveJobberBill, JobberBillSchema, payJobberBill, type JobberBill } from "./jobber-bill";
import { SupplierInvoiceSchema } from "./supplier-invoice";
import type { Actor } from "./requisition";

// E20.4 edges: AC 4-5 and main's ruling 1 (no "paid" status; paidIn set once by payJobberBill).
const finance: Actor = { id: "u2", name: "Farah Khan", role: "finance" };
const sourcing: Actor = { id: "u1", name: "Asha", role: "sourcing" };
const at = "2026-12-22T04:30:00.000Z";

const tds: Tds = {
  section: "194C", pct: 2, base: 41400, taxedBase: 41400, amount: 828, caughtUp: [],
  deductedOn: "2026-12-22", note: "194C at 2 %: ₹41,400 is over ₹30,000 in one bill.",
};
const old: JobberBill = {
  id: "jb-000001", createdAt: at, updatedAt: at, number: "JB-000001", supplierId: "sup-kavya", companyId: "co-in",
  supplierRef: "K-1", billDate: "2026-12-20", taxPct: 5, status: "recorded",
  lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 690, rate: 60 }],
  history: [{ at, by: "Asha", text: "Asha recorded jobber bill JB-000001." }],
};
const approved: JobberBill = { ...old, status: "approved", tds };

describe("payJobberBill (ruling 1)", () => {
  it("pays an approved bill once, keeps status approved and the earlier history", () => {
    const r = payJobberBill(approved, "PR-000001", { user: finance, at });
    expect(r).toEqual({
      ok: true,
      patch: { status: "approved", paidIn: "PR-000001", history: [...approved.history, { at, by: "Farah Khan", text: "Paid in PR-000001." }] },
    });
  });

  it("refuses a recorded bill", () => {
    expect(payJobberBill(old, "PR-000001", { user: finance, at })).toEqual({ ok: false, error: "JB-000001 is not approved for payment." });
  });

  it("refuses a bill already paid, naming the first run", () => {
    expect(payJobberBill({ ...approved, paidIn: "PR-000001" }, "PR-000002", { user: finance, at })).toEqual({
      ok: false,
      error: "JB-000001 is already paid in PR-000001.",
    });
  });

  it("refuses a user who cannot decide invoices", () => {
    expect(payJobberBill(approved, "PR-000001", { user: sourcing, at })).toEqual({ ok: false, error: "Only finance or the founder can pay a jobber bill." });
  });
});

describe("approveJobberBill after TDS is frozen (AC 4)", () => {
  it("refuses a second approval and its refusal carries no tds to overwrite", () => {
    const r = approveJobberBill(approved, { user: finance, at });
    expect(r).toEqual({ ok: false, error: "JB-000001 is already approved." });
  });
});

describe("schemas (AC 5)", () => {
  it("parse an old bill with neither tds nor paidIn", () => {
    const parsed = JobberBillSchema.parse(old);
    expect(parsed.tds).toBeUndefined();
    expect(parsed.paidIn).toBeUndefined();
  });

  it("keep a frozen tds and paidIn on a bill as stored", () => {
    expect(JobberBillSchema.parse({ ...approved, paidIn: "PR-000001" })).toMatchObject({ tds, paidIn: "PR-000001" });
  });

  it("refuse a bill with status paid (there is no such status)", () => {
    expect(JobberBillSchema.safeParse({ ...approved, status: "paid" }).success).toBe(false);
  });

  it.each([
    ["a fractional amount", { amount: 828.5 }],
    ["an unknown section", { section: "194X" }],
    ["a bad deductedOn", { deductedOn: "22/12/2026" }],
    ["no caughtUp", { caughtUp: undefined }],
  ])("refuse a tds with %s", (_, bad) => {
    expect(JobberBillSchema.safeParse({ ...approved, tds: { ...tds, ...bad } }).success).toBe(false);
  });

  it("refuse an invoice tds with a string amount, and accept a valid one", () => {
    const inv = {
      id: "inv-x", createdAt: at, updatedAt: at, number: "INV-X", poId: "po-1", supplierId: "sup-kavya", supplierRef: "K-9",
      invoiceDate: "2026-11-28", dueDate: "2026-12-28", status: "approved",
      lines: [{ poLineId: "l1", materialId: "mat-1", uom: "pcs", qty: 1, rate: 100 }], history: [],
    };
    const good = SupplierInvoiceSchema.safeParse({ ...inv, tds });
    const bad = SupplierInvoiceSchema.safeParse({ ...inv, tds: { ...tds, amount: "828" } });
    expect(good.success).toBe(true);
    expect(bad.success).toBe(false);
  });
});
