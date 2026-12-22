import { JobberBillSchema, payJobberBill, type JobberBill } from "@enzi/domain/procurement/jobber-bill";
import { SupplierInvoiceSchema } from "@enzi/domain/procurement/supplier-invoice";

import { approveBill, jobberBillRepo } from "./jobber-bills/data";
import { invoiceRepo } from "./invoices/data";
import { supplierRepo } from "./suppliers/data";
import { tdsAtApproval } from "./tds";

const ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" as const }, at: "2026-12-22T04:30:00.000Z" };

const bill = (companyId: string, supplierId: string) =>
  jobberBillRepo.create({
    number: "JB-000001",
    supplierId,
    companyId,
    supplierRef: "K-1",
    billDate: "2026-12-20",
    taxPct: 5,
    lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 690, rate: 60 }],
    status: "recorded",
    history: [],
  } as Omit<JobberBill, "id" | "createdAt" | "updatedAt">);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
});
afterEach(() => vi.useRealTimers());

describe("tdsAtApproval", () => {
  it("counts the supplier's approved and paid co-in documents", async () => {
    // SupplierSchema has no tdsSection until E20.3, so the store would drop it.
    vi.spyOn(supplierRepo, "list").mockResolvedValueOnce({
      items: [{ id: "sup-shree", name: "Shree Textiles Surat", country: "India", pan: "AAAPS1234C", tdsSection: "194Q" }],
    } as never);
    const tds = await tdsAtApproval("invoice", "inv-000001");
    expect(tds).toMatchObject({ amount: 0, base: 374400, deductedOn: "2026-12-22" });
    expect(tds!.note).toBe("194Q: ₹11,10,900 bought from Shree Textiles Surat this year, under ₹50,00,000; nothing deducted.");
  });
});

describe("earlier documents", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keep a held invoice in the year once it carries TDS", async () => {
    vi.spyOn(supplierRepo, "list").mockResolvedValue({
      items: [{ id: "sup-shree", name: "Shree Textiles Surat", country: "India", pan: "AAAPS1234C", tdsSection: "194Q" }],
    } as never);
    const tds = (await tdsAtApproval("invoice", "inv-000005"))!;
    await invoiceRepo.update("inv-000005", { status: "on-hold", heldFrom: "approved" });
    expect((await tdsAtApproval("invoice", "inv-000001"))!.note).toContain("₹6,48,900");
    await invoiceRepo.update("inv-000005", { tds });
    expect((await tdsAtApproval("invoice", "inv-000001"))!.note).toContain("₹11,10,900");
  });
});

describe("approveBill", () => {
  const jobber = (tdsSection?: string) =>
    vi.spyOn(supplierRepo, "list").mockResolvedValue({
      items: [{ id: "sup-kavya", name: "Kavya Apparels Tiruppur", country: "India", pan: "AAACK5678D", tdsSection }],
    } as never);
  afterEach(() => vi.restoreAllMocks());

  it("freezes TDS on an approved 194C bill and refuses a second approval", async () => {
    jobber("194C");
    const { id } = await bill("co-in", "sup-kavya");
    const r = await approveBill(id, ctx);
    expect(r).toMatchObject({ ok: true, patch: { status: "approved", tds: { base: 41400, amount: 828 } } });
    expect(await approveBill(id, ctx)).toEqual({ ok: false, error: "JB-000001 is already approved." });
  });

  it("stores none for a Singapore bill", async () => {
    jobber("194C");
    const { id } = await bill("co-sg", "sup-kavya");
    await approveBill(id, ctx);
    expect((await jobberBillRepo.get(id))!.tds).toBeUndefined();
  });

  it("stores none for a jobber with no section", async () => {
    jobber();
    const { id } = await bill("co-in", "sup-kavya");
    await approveBill(id, ctx);
    expect((await jobberBillRepo.get(id))!.tds).toBeUndefined();
  });
});

describe("schemas", () => {
  it("parse old records, and a bill is paid once", async () => {
    const old = (await invoiceRepo.get("inv-000004"))!;
    expect(SupplierInvoiceSchema.parse(old).tds).toBeUndefined();
    const b = await bill("co-in", "sup-kavya");
    const paid = payJobberBill({ ...b, status: "approved" }, "PR-000001", ctx);
    expect(paid).toMatchObject({ ok: true, patch: { status: "approved", paidIn: "PR-000001" } });
    expect(paid.ok && paid.patch.history.at(-1)?.text).toBe("Paid in PR-000001.");
    expect(JobberBillSchema.parse({ ...b, status: "approved", paidIn: "PR-000001" }).paidIn).toBe("PR-000001");
    expect(payJobberBill({ ...b, status: "approved", paidIn: "PR-000001" }, "PR-000002", ctx).ok).toBe(false);
    expect(payJobberBill(b, "PR-000001", ctx).ok).toBe(false);
  });
});
