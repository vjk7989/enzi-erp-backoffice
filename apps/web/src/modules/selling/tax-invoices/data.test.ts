import { ValidationError } from "@enzi/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { creditNoteRepo, issueCreditNote, issueTaxInvoice, taxInvoiceRepo, type InvoiceSource } from "./data";

// These tests start from an empty register; the shipped-order invoices live in the seed (S3.3.4).
vi.mock("@/src/data/seed/selling/tax-invoices-web.json", () => ({ default: [] }));
vi.mock("@/src/data/seed/selling/credit-notes.json", () => ({ default: [] })); // credit notes are numbered from an empty register here

const src = (over: Partial<InvoiceSource> = {}): InvoiceSource => ({
  series: "W",
  locationId: "loc-bhiwandi",
  date: "2026-12-11",
  recipient: { name: "Asha Rao", address: "12 MG Road, Pune" },
  placeOfSupplyState: "MH",
  lines: [{ skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 2, unitPrice: 1050 }],
  refType: "sales-order",
  refId: "o1",
  ...over,
});

// The till sales are seeded with their invoices; these tests count numbers from an empty register.
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:tax-invoices", "[]");
});

describe("tax invoices", () => {
  it("splits CGST + SGST inside the state", async () => {
    const inv = await issueTaxInvoice(src());
    expect(inv.number).toBe("MH-W-2627-000001");
    expect(inv.totals).toEqual({ taxable: 2000, cgst: 50, sgst: 50, igst: 0, total: 2100 });
    expect(inv.placeOfSupply).toEqual({ name: "Maharashtra", stateCode: "27" });
  });

  it("charges IGST across states", async () => {
    const inv = await issueTaxInvoice(src({ placeOfSupplyState: "DL", refId: "o2" }));
    expect(inv.totals).toMatchObject({ cgst: 0, sgst: 0, igst: 100 });
  });

  it("numbers consecutively per registration and series", async () => {
    const a = await issueTaxInvoice(src({ refId: "a" }));
    const b = await issueTaxInvoice(src({ refId: "b" }));
    const till = await issueTaxInvoice(src({ refId: "c", series: "KM", locationId: "loc-store-khan", placeOfSupplyState: "DL" }));
    expect([a.number, b.number]).toEqual(["MH-W-2627-000001", "MH-W-2627-000002"]);
    expect(till.number).toBe("DL-KM-2627-00001");
  });

  it("gives one number for a double issue", async () => {
    const [a, b] = await Promise.all([issueTaxInvoice(src()), issueTaxInvoice(src())]);
    expect(a.number).toBe(b.number);
    expect(await issueTaxInvoice(src())).toMatchObject({ id: a.id });
    expect((await taxInvoiceRepo.list()).total).toBe(1);
  });

  it("refuses an invalid document and burns no number", async () => {
    await expect(issueTaxInvoice(src({ lines: [] }))).rejects.toBeInstanceOf(ValidationError);
    await expect(issueTaxInvoice(src({ lines: [{ skuId: "s", hsn: "6109", description: "x", qty: 0, unitPrice: 10 }] }))).rejects.toBeInstanceOf(ValidationError);
    expect((await issueTaxInvoice(src())).number).toBe("MH-W-2627-000001");
  });

  it("issues a credit note that cites the original", async () => {
    const inv = await issueTaxInvoice(src({ placeOfSupplyState: "DL" }));
    const cn = await issueCreditNote(inv, [{ skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 1, unitPrice: 1050 }], "2026-12-12");
    expect(cn).toMatchObject({ number: "MH-CN-2627-00001", originalInvoiceNumber: inv.number, originalInvoiceDate: "2026-12-11" });
    expect(cn.totals).toMatchObject({ igst: 50, total: 1050 });
    expect((await creditNoteRepo.list()).total).toBe(1);
  });

  it("exposes no update or delete", () => {
    expect(Object.keys(taxInvoiceRepo).sort()).toEqual(["get", "list"]);
    expect(Object.keys(creditNoteRepo).sort()).toEqual(["get", "list"]);
  });

  it("splits the line value, so CGST and SGST differ by at most one paisa", async () => {
    const inv = await issueTaxInvoice(src({ lines: [{ skuId: "s", hsn: "6109", description: "Tee", qty: 3, unitPrice: 999 }] }));
    const l = inv.lines[0]!;
    expect(l.total).toBe(2997);
    expect(Math.round((l.sgst - l.cgst) * 100)).toBeLessThanOrEqual(1);
    expect(Math.round((l.taxable + l.cgst + l.sgst) * 100)).toBe(299700);
  });

  it("keeps two ref strings that only differ by a colon apart", async () => {
    const [a, b] = await Promise.all([issueTaxInvoice(src({ refType: "a:b", refId: "c" })), issueTaxInvoice(src({ refType: "a", refId: "b:c" }))]);
    expect(a.id).not.toBe(b.id);
  });

  it("dates a credit note today (local date) by default", async () => {
    const inv = await issueTaxInvoice(src({ date: "2026-12-01" }));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 20, 12, 0));
    const cn = await issueCreditNote(inv, [{ skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 1, unitPrice: 1050 }]);
    vi.useRealTimers();
    expect(cn.date).toBe("2026-12-20");
  });

  it("refuses a credit note for an invoice that was never issued, burning no number", async () => {
    const inv = await issueTaxInvoice(src());
    const ghost = { ...inv, id: "tin-ghost" };
    await expect(issueCreditNote(ghost, [{ skuId: "sku-1", hsn: "6109", description: "x", qty: 1, unitPrice: 10 }], "2026-12-12")).rejects.toBeInstanceOf(ValidationError);
    expect((await creditNoteRepo.list()).total).toBe(0);
    expect((await issueCreditNote(inv, [{ skuId: "sku-1", hsn: "6109", description: "x", qty: 1, unitPrice: 10 }], "2026-12-12")).number).toBe("MH-CN-2627-00001");
  });

  it("refuses credit beyond the invoiced quantity, across all its credit notes, by SKU", async () => {
    const inv = await issueTaxInvoice(src());
    const line = (skuId: string, qty: number) => [{ skuId, hsn: "6109", description: "x", qty, unitPrice: 1050 }];
    await issueCreditNote(inv, line("sku-1", 1), "2026-12-12");
    await expect(issueCreditNote(inv, line("sku-1", 2), "2026-12-12")).rejects.toBeInstanceOf(ValidationError);
    await expect(issueCreditNote(inv, line("sku-other", 1), "2026-12-12")).rejects.toBeInstanceOf(ValidationError);
    await expect(issueCreditNote(inv, line("sku-1", 1), "2026-12-12")).resolves.toBeDefined();
    await expect(issueCreditNote(inv, line("sku-1", 1), "2026-12-12")).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses a credit note dated before its invoice", async () => {
    const inv = await issueTaxInvoice(src());
    await expect(issueCreditNote(inv, [{ skuId: "sku-1", hsn: "6109", description: "x", qty: 1, unitPrice: 10 }], "2026-12-10")).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses a series that does not belong to the issuing location", async () => {
    await expect(issueTaxInvoice(src({ series: "KM" }))).rejects.toBeInstanceOf(ValidationError);
    await expect(issueTaxInvoice(src({ series: "BD", locationId: "loc-store-khan", placeOfSupplyState: "DL" }))).rejects.toBeInstanceOf(ValidationError);
    await expect(issueTaxInvoice(src({ locationId: "loc-store-khan", placeOfSupplyState: "DL" }))).rejects.toBeInstanceOf(ValidationError);
    expect((await issueTaxInvoice(src({ locationId: "loc-hq" }))).number).toBe("MH-W-2627-000001");
    expect((await issueTaxInvoice(src({ refId: "z", series: "BD", locationId: "loc-store-bandra" }))).number).toBe("MH-BD-2627-00001");
  });
});
