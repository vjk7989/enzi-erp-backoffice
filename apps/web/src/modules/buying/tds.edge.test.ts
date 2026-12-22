import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { JobberBill } from "@enzi/domain/procurement/jobber-bill";

import { approveBill, jobberBillRepo } from "./jobber-bills/data";
import { invoiceRepo } from "./invoices/data";
import { supplierRepo } from "./suppliers/data";
import { tdsAtApproval } from "./tds";

// E20.4 edges, from AC 2-4 and main's ruling 2 (which documents count as earlier).
const finance = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" as const }, at: "2026-12-22T04:30:00.000Z" };
const sourcing = { user: { id: "usr-kabir", name: "Kabir", role: "sourcing" as const }, at: "2026-12-22T04:30:00.000Z" };

type Sup = { id: string; name: string; country: string; pan?: string; tdsSection?: string };
const SHREE: Sup = { id: "sup-shree", name: "Shree Textiles Surat", country: "India", pan: "AAAPS1234C", tdsSection: "194Q" };
const KAVYA: Sup = { id: "sup-kavya", name: "Kavya Apparels Tiruppur", country: "India", pan: "AAACK5678D", tdsSection: "194C" };
// SupplierSchema has no tdsSection until E20.3, so the supplier list is mocked (ruling 4).
const suppliers = (...items: Sup[]) => vi.spyOn(supplierRepo, "list").mockResolvedValue({ items } as never);

const shreeNote = (fy: string) => `194Q: ${fy} bought from Shree Textiles Surat this year, under ₹50,00,000; nothing deducted.`;
const AC2 = shreeNote("₹11,10,900");
// INV-000001 (₹3,74,400) + paid INV-000002 (₹2,74,500), without approved INV-000005 (₹4,62,000).
const WITHOUT_005 = shreeNote("₹6,48,900");

const bill = (over: Partial<JobberBill> = {}) =>
  jobberBillRepo.create({
    number: "JB-000001",
    supplierId: "sup-kavya",
    companyId: "co-in",
    supplierRef: "K-1",
    billDate: "2026-12-20",
    taxPct: 5,
    lines: [{ orderId: "prd-000001", orderNumber: "PRD-000001", jobId: "job-1", challan: "JWC-000001", stage: "Embroidery", qty: 690, rate: 60 }],
    status: "recorded",
    history: [],
    ...over,
  } as Omit<JobberBill, "id" | "createdAt" | "updatedAt">);
// A ₹1,00,000 bill (GST excluded) for Shree, to show what bills add to the year.
const shreeBill = (status: JobberBill["status"], companyId = "co-in") =>
  bill({ supplierId: "sup-shree", companyId, status, lines: [{ orderId: "prd-1", orderNumber: "PRD-1", jobId: "j", challan: "C", stage: "Dyeing", qty: 1000, rate: 100 }] });

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("earlier documents (ruling 2)", () => {
  it("leave out the document itself, even when it is already approved", async () => {
    suppliers(SHREE);
    // INV-000005 is approved: ₹4,62,000 + paid INV-000002 ₹2,74,500; INV-000001 is a difference, so not counted.
    expect((await tdsAtApproval("invoice", "inv-000005"))!.note).toBe(shreeNote("₹7,36,500"));
  });

  it("leave out the same supplier's invoice from the previous FY (31 March), keep one from 1 April", async () => {
    suppliers(SHREE);
    await invoiceRepo.update("inv-000005", { invoiceDate: "2026-03-31" });
    expect((await tdsAtApproval("invoice", "inv-000001"))!.note).toBe(WITHOUT_005);
    await invoiceRepo.update("inv-000005", { invoiceDate: "2026-04-01" });
    expect((await tdsAtApproval("invoice", "inv-000001"))!.note).toBe(AC2);
  });

  it("leave out an earlier invoice that is not approved or paid and carries no tds", async () => {
    suppliers(SHREE);
    await invoiceRepo.update("inv-000005", { status: "difference" });
    expect((await tdsAtApproval("invoice", "inv-000001"))!.note).toBe(WITHOUT_005);
  });

  it("leave out another supplier's approved documents", async () => {
    suppliers(SHREE, KAVYA);
    await invoiceRepo.update("inv-000007", { status: "approved" }); // Kavya, ₹2,52,000, co-in
    await bill({ status: "approved" }); // Kavya bill
    expect((await tdsAtApproval("invoice", "inv-000001"))!.note).toBe(AC2);
  });

  it("count the supplier's approved co-in jobber bill at its net, but not a recorded or co-sg one", async () => {
    suppliers(SHREE);
    await shreeBill("recorded");
    await shreeBill("approved", "co-sg");
    expect((await tdsAtApproval("invoice", "inv-000001"))!.note).toBe(AC2);
    await shreeBill("approved");
    expect((await tdsAtApproval("invoice", "inv-000001"))!.note).toBe(shreeNote("₹12,10,900"));
  });
});

describe("no TDS applies", () => {
  it("for a co-sg invoice of an Indian supplier with a section", async () => {
    suppliers({ id: "sup-meghna", name: "Meghna", country: "India", pan: "AAACM1111A", tdsSection: "194Q" });
    expect(await tdsAtApproval("invoice", "inv-000011")).toBeUndefined();
  });

  it("for a non-India supplier with a section on a co-in invoice", async () => {
    suppliers({ ...SHREE, country: "Singapore" });
    expect(await tdsAtApproval("invoice", "inv-000001")).toBeUndefined();
  });

  it("for an unknown document or a supplier that is not in the list", async () => {
    suppliers(KAVYA);
    expect(await tdsAtApproval("invoice", "inv-999999")).toBeUndefined();
    expect(await tdsAtApproval("jobber-bill", "inv-000001")).toBeUndefined(); // wrong kind for the id
    expect(await tdsAtApproval("invoice", "inv-000001")).toBeUndefined(); // Shree is missing
  });
});

describe("approveBill (AC 3-4)", () => {
  it("bases a jobber bill's TDS on its net without GST", async () => {
    suppliers(KAVYA);
    // 690 x 60.5 = ₹41,745 net; with 12 % GST it would be ₹46,754.40.
    const { id } = await bill({ taxPct: 12, lines: [{ orderId: "p", orderNumber: "P", jobId: "j", challan: "C", stage: "S", qty: 690, rate: 60.5 }] });
    const r = await approveBill(id, finance);
    expect(r).toMatchObject({ ok: true, patch: { tds: { section: "194C", base: 41745, taxedBase: 41745, amount: 835, deductedOn: "2026-12-22" } } });
  });

  it("refuses a second approval and keeps the frozen tds after the section changes", async () => {
    const spy = suppliers(KAVYA);
    const { id } = await bill();
    await approveBill(id, finance);
    const frozen = (await jobberBillRepo.get(id))!.tds;
    expect(frozen).toMatchObject({ section: "194C", amount: 828 });
    spy.mockResolvedValue({ items: [{ ...KAVYA, tdsSection: "194J-professional" }] } as never);
    vi.setSystemTime(new Date("2026-12-24T10:00:00+05:30"));
    expect(await approveBill(id, finance)).toEqual({ ok: false, error: "JB-000001 is already approved." });
    expect((await jobberBillRepo.get(id))!.tds).toEqual(frozen);
  });

  it("keeps a tds the bill already carries instead of recomputing it", async () => {
    suppliers(KAVYA);
    const kept = { section: "194C" as const, pct: 1, base: 41400, taxedBase: 41400, amount: 414, caughtUp: [], deductedOn: "2026-12-01", note: "kept" };
    const { id } = await bill({ tds: kept });
    await approveBill(id, finance);
    expect((await jobberBillRepo.get(id))!).toMatchObject({ status: "approved", tds: kept });
  });

  it("leaves the bill unchanged when the approver may not decide", async () => {
    suppliers(KAVYA);
    const before = await bill();
    const r = await approveBill(before.id, sourcing);
    expect(r).toEqual({ ok: false, error: "Only finance or the founder can approve a jobber bill." });
    expect(await jobberBillRepo.get(before.id)).toEqual(before);
  });

  it("says the bill is gone for an unknown id", async () => {
    suppliers(KAVYA);
    expect(await approveBill("jb-999999", finance)).toEqual({ ok: false, error: "That bill is no longer there." });
  });
});
