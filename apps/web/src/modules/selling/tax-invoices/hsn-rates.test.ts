// E2.3: sale tax comes from the HSN master on the document date; credit notes keep the invoice's HSN and rate.
import { beforeEach, describe, expect, it } from "vitest";
import { creditNoteRepo, issueCreditNote, issueTaxInvoice, taxInvoiceRepo, type InvoiceSource, type SourceLine } from "./data";
import { hsnRepo } from "@/src/modules/stock/tax/data";

const tee: SourceLine = { skuId: "sku-1", hsn: "6109", description: "Tee", qty: 1, unitPrice: 2999 };
const src = (date: string, refId: string, lines: SourceLine[] = [tee]): InvoiceSource => ({
  series: "W",
  locationId: "loc-bhiwandi",
  date,
  recipient: { name: "Asha Rao", address: "12 MG Road, Pune" },
  placeOfSupplyState: "MH",
  lines,
  refType: "sales-order",
  refId,
});

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:tax-invoices", "[]");
  localStorage.setItem("enzi:v1:credit-notes", "[]");
  const hsn = (await hsnRepo.list({ pageSize: 1000 })).items.find((h) => h.code === "6109")!;
  await hsnRepo.update(hsn.id, { rates: [...hsn.rates, { from: "2027-04-01", rule: { kind: "flat", rate: 5 } }] } as never);
});

describe("rate on the sale date", () => {
  it("a Rs 2,999 tee is 18% on 31 Mar 2027 and 5% on 1 Apr 2027", async () => {
    const a = await issueTaxInvoice(src("2027-03-31", "a"));
    const b = await issueTaxInvoice(src("2027-04-01", "b"));
    expect([a.lines[0].rate, a.totals.cgst + a.totals.sgst]).toEqual([18, 457.47]);
    expect([b.lines[0].rate, Math.round((b.totals.cgst + b.totals.sgst) * 100) / 100]).toEqual([5, 142.81]);
  });

  it("a credit note dated 2 Apr keeps the invoice's 18% and HSN, whatever the caller passes", async () => {
    const inv = await issueTaxInvoice(src("2027-03-31", "a"));
    const cn = await issueCreditNote(inv, [{ ...tee, hsn: "6105" }], "2027-04-02");
    expect(cn.lines[0].hsn).toBe("6109");
    expect(cn.lines[0].rate).toBe(18);
    expect(Math.round((cn.totals.cgst + cn.totals.sgst) * 100) / 100).toBe(457.47);
  });

  it("an HSN outside the master is refused with the sale sentence and nothing is saved", async () => {
    await expect(issueTaxInvoice(src("2026-12-11", "x", [{ ...tee, hsn: "6111" }]))).rejects.toMatchObject({ fieldErrors: { _: ["HSN 6111 is not in the tax master, so it cannot be taxed. Add it in Tax master first."] } });
    expect((await taxInvoiceRepo.list({ pageSize: 10 })).items).toHaveLength(0);
  });

  it("credit-note refusals keep their order: unknown SKU is refused as over-credit, before any HSN lookup", async () => {
    const inv = await issueTaxInvoice(src("2026-12-11", "a"));
    await expect(issueCreditNote(inv, [{ ...tee, skuId: "nope" }], "2026-12-12")).rejects.toMatchObject({ fieldErrors: { _: [expect.stringContaining("Cannot credit 1 of nope")] } });
    await expect(issueCreditNote(inv, [tee], "2026-12-01")).rejects.toMatchObject({ fieldErrors: { _: ["A credit note cannot be dated before its invoice"] } });
    expect((await creditNoteRepo.list({ pageSize: 10 })).items).toHaveLength(0);
  });
});
