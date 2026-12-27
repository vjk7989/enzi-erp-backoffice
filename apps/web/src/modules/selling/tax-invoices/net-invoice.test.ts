import { describe, expect, it } from "vitest";
import { creditNoteRepo, invoiceProblem, issueCreditNote, issueTaxInvoice, taxInvoiceRepo, type InvoiceSource, type SourceLine, type StoredCreditNote } from "./data";

const tee: SourceLine = { skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 3, unitPrice: 333.33 };
const src = (refId: string, over: Partial<InvoiceSource> = {}): InvoiceSource => ({
  series: "B",
  locationId: "loc-bhiwandi",
  date: "2026-12-19",
  recipient: { name: "Kiran Traders", address: "Pune, Maharashtra" },
  placeOfSupplyState: "MH",
  lines: [tee],
  refType: "business-delivery",
  refId,
  netPrices: true,
  customerId: "bc-1",
  dueOn: "2027-01-18",
  ...over,
});

describe("business invoices", () => {
  it("adds GST to the price, numbers in series B and credits piece by piece to the paisa", async () => {
    const inv = await issueTaxInvoice(src("BO-000001-1"));
    expect(inv).toMatchObject({ number: "MH-B-2627-000001", customerId: "bc-1", dueOn: "2027-01-18" });
    expect(inv.totals).toEqual({ taxable: 999.99, cgst: 25, sgst: 25, igst: 0, total: 1049.99 });
    expect((await issueTaxInvoice(src("BO-000001-1"))).id).toBe(inv.id);
    const notes: StoredCreditNote[] = [];
    for (const date of ["2026-12-20", "2026-12-21", "2026-12-22"]) notes.push(await issueCreditNote(inv, [{ ...tee, qty: 1 }], date));
    expect(notes.map((n) => [n.totals.taxable, Math.round((n.totals.cgst + n.totals.sgst) * 100) / 100])).toEqual([
      [333.33, 16.67],
      [333.33, 16.67],
      [333.33, 16.66],
    ]);
    const sum = (k: "cgst" | "sgst" | "total") => Math.round(notes.reduce((a, n) => a + n.totals[k], 0) * 100) / 100;
    expect([sum("cgst"), sum("sgst"), sum("total")]).toEqual([25, 25, 1049.99]);
  });

  it("charges IGST to another state and picks the rate from the price without GST", async () => {
    const inv = await issueTaxInvoice(src("d2", { placeOfSupplyState: "KA", lines: [{ ...tee, qty: 100, unitPrice: 800 }] }));
    expect(inv.totals).toEqual({ taxable: 80000, cgst: 0, sgst: 0, igst: 4000, total: 84000 });
    const band = await issueTaxInvoice(src("d3", { lines: [{ ...tee, unitPrice: 2500 }, { ...tee, skuId: "sku-2", unitPrice: 2500.01 }] }));
    expect(band.lines.map((l) => l.rate)).toEqual([5, 18]);
  });

  it("says what would stop it, and writes nothing", async () => {
    const before = (await taxInvoiceRepo.list({ pageSize: 9999 })).total;
    expect(await invoiceProblem(src("d4"))).toBeUndefined();
    expect(await invoiceProblem(src("d4", { lines: [{ ...tee, hsn: "9999" }] }))).toContain("HSN 9999 is not in the tax master");
    expect(await invoiceProblem(src("d4", { locationId: "loc-hq" }))).toBe("Series B cannot be issued from loc-hq");
    expect((await taxInvoiceRepo.list({ pageSize: 9999 })).total).toBe(before);
    expect((await creditNoteRepo.list({ pageSize: 9999 })).items.every((n) => !n.number.includes("-B-"))).toBe(true);
  });
});
