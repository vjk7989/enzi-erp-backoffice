// E2.3 edge cases: sale tax from the HSN master on the document date (R5, R6, ADR-131); credit notes keep the invoice's HSN and rate.
import { beforeEach, describe, expect, it } from "vitest";
import { creditNoteRepo, issueCreditNote, issueTaxInvoice, taxInvoiceRepo, type InvoiceSource, type SourceLine } from "./data";
import { hsnRepo } from "@/src/modules/stock/tax/data";

const tee: SourceLine = { skuId: "sku-1", hsn: "6109", description: "Tee", qty: 1, unitPrice: 2999 };
const src = (date: string, refId: string, over: Partial<InvoiceSource> = {}): InvoiceSource => ({
  series: "W",
  locationId: "loc-bhiwandi",
  date,
  recipient: { name: "Asha Rao", address: "12 MG Road, Pune" },
  placeOfSupplyState: "MH",
  lines: [tee],
  refType: "sales-order",
  refId,
  ...over,
});
const invoices = async () => (await taxInvoiceRepo.list({ pageSize: 1000 })).items;
const notes = async () => (await creditNoteRepo.list({ pageSize: 1000 })).items;
const saleSentence = (code: string) => `HSN ${code} is not in the tax master, so it cannot be taxed. Add it in Tax master first.`;

/** 6109 changes to flat 5% from 2027-04-01 (R6 worked example). */
async function changeTeeRate() {
  const hsn = (await hsnRepo.list({ pageSize: 1000 })).items.find((h) => h.code === "6109")!;
  await hsnRepo.update(hsn.id, { rates: [...hsn.rates, { from: "2027-04-01", rule: { kind: "flat", rate: 5 } }] } as never);
}

beforeEach(() => {
  localStorage.clear(); // the HSN master goes back to its seed
  localStorage.setItem("enzi:v1:tax-invoices", "[]");
  localStorage.setItem("enzi:v1:credit-notes", "[]");
});

describe("AC1: seeded rates stay as they were", () => {
  it("with the seeded master, the six-line mix keeps rates [5,5,5,18,18,5]", async () => {
    const lines: SourceLine[] = [
      { skuId: "a", hsn: "6109", description: "Tee", qty: 3, unitPrice: 999 },
      { skuId: "b", hsn: "6203", description: "Jogger", qty: 7, unitPrice: 1049.99 },
      { skuId: "c", hsn: "6110", description: "Hoodie at 5% edge", qty: 1, unitPrice: 2625 },
      { skuId: "d", hsn: "6110", description: "Hoodie over edge", qty: 1, unitPrice: 2625.01 },
      { skuId: "e", hsn: "4202", description: "Bag", qty: 3, unitPrice: 333.33 },
      { skuId: "f", hsn: "6109", description: "Socks", qty: 11, unitPrice: 0.07 },
    ];
    const inv = await issueTaxInvoice(src("2026-12-11", "mix", { lines }));
    expect(inv.lines.map((l) => l.rate)).toEqual([5, 5, 5, 18, 18, 5]);
    expect(inv.number).toBe("MH-W-2627-000001");
  });
});

describe("AC2: the rate in force on the invoice date", () => {
  beforeEach(changeTeeRate);

  it("31 Mar 2027 is 18% (CGST 228.73, SGST 228.74); 1 Apr 2027 is 5% (CGST 71.40, SGST 71.41), each in its own year's series", async () => {
    const a = await issueTaxInvoice(src("2027-03-31", "a"));
    const b = await issueTaxInvoice(src("2027-04-01", "b"));
    expect(a.lines[0]).toMatchObject({ rate: 18, taxable: 2541.53, cgst: 228.73, sgst: 228.74, igst: 0, total: 2999 });
    expect(b.lines[0]).toMatchObject({ rate: 5, taxable: 2856.19, cgst: 71.4, sgst: 71.41, igst: 0, total: 2999 });
    expect([a.number, b.number]).toEqual(["MH-W-2627-000001", "MH-W-2728-000001"]);
  });

  it("an inter-state invoice on the change date is IGST at the new 5%", async () => {
    const inv = await issueTaxInvoice(src("2027-04-01", "ka", { placeOfSupplyState: "KA" }));
    expect(inv.lines[0]).toMatchObject({ rate: 5, cgst: 0, sgst: 0, igst: 142.81, taxable: 2856.19 });
    expect(inv.totals).toMatchObject({ cgst: 0, sgst: 0, igst: 142.81 });
  });

  it("the old rule's band still applies the day before the change: a Rs 999 tee on 31 Mar 2027 is 5%", async () => {
    const inv = await issueTaxInvoice(src("2027-03-31", "cheap", { lines: [{ ...tee, unitPrice: 999 }] }));
    expect(inv.lines[0]!.rate).toBe(5);
  });
});

describe("dates before GST", () => {
  it("1 Jul 2017, the first day of the seeded rates, is taxed", async () => {
    const inv = await issueTaxInvoice(src("2017-07-01", "first"));
    expect(inv.lines[0]!.rate).toBe(18);
    expect(inv.number).toBe("MH-W-1718-000001");
  });

  it("30 Jun 2017 is refused; nothing is saved and no number is used", async () => {
    await expect(issueTaxInvoice(src("2017-06-30", "early"))).rejects.toMatchObject({ fieldErrors: { _: ["HSN 6109 has no GST rate on 30 Jun 2017."] } });
    expect(await invoices()).toHaveLength(0);
    expect((await issueTaxInvoice(src("2017-07-01", "first"))).number).toBe("MH-W-1718-000001");
  });
});

describe("AC4: an HSN missing from the master", () => {
  it("is refused with the R5 sale sentence; nothing is saved and the next number is unchanged", async () => {
    await issueTaxInvoice(src("2026-12-11", "one"));
    await expect(issueTaxInvoice(src("2026-12-11", "x", { lines: [{ ...tee, hsn: "6111" }] }))).rejects.toMatchObject({ fieldErrors: { _: [saleSentence("6111")] } });
    expect(await invoices()).toHaveLength(1);
    expect((await issueTaxInvoice(src("2026-12-11", "two"))).number).toBe("MH-W-2627-000002");
  });

  it("one unknown line in a mixed invoice refuses the whole invoice", async () => {
    const lines: SourceLine[] = [tee, { skuId: "sku-2", hsn: "6111", description: "Odd", qty: 1, unitPrice: 500 }, { ...tee, skuId: "sku-3" }];
    await expect(issueTaxInvoice(src("2026-12-11", "mixed", { lines }))).rejects.toMatchObject({ fieldErrors: { _: [saleSentence("6111")] } });
    expect(await invoices()).toHaveLength(0);
    expect((await issueTaxInvoice(src("2026-12-11", "ok"))).number).toBe("MH-W-2627-000001");
  });

  it("a refused ref can be issued once its code is fixed", async () => {
    await expect(issueTaxInvoice(src("2026-12-11", "r", { lines: [{ ...tee, hsn: "6111" }] }))).rejects.toThrow();
    expect((await issueTaxInvoice(src("2026-12-11", "r"))).lines[0]!.hsn).toBe("6109");
  });
});

describe("AC3: credit notes keep the invoice line's HSN and rate", () => {
  it("dated 2 Apr 2027 after the change, the note stays 18% on 6109 and reverses Rs 457.47, whatever HSN the caller passes", async () => {
    await changeTeeRate();
    const inv = await issueTaxInvoice(src("2027-03-31", "a"));
    const cn = await issueCreditNote(inv, [{ ...tee, hsn: "6111" }], "2027-04-02");
    expect(cn.lines[0]).toMatchObject({ hsn: "6109", rate: 18, cgst: 228.73, sgst: 228.74 });
    expect(cn.originalInvoiceNumber).toBe(inv.number);
  });

  it("an inter-state invoice's credit keeps IGST at the invoice's 18% after the change", async () => {
    await changeTeeRate();
    const inv = await issueTaxInvoice(src("2027-03-31", "ka", { placeOfSupplyState: "KA" }));
    const cn = await issueCreditNote(inv, [tee], "2027-04-02");
    expect(cn.lines[0]).toMatchObject({ rate: 18, cgst: 0, sgst: 0, igst: 457.47 });
  });

  it("the stored rate is kept even when the code has since left the master", async () => {
    const inv = await issueTaxInvoice(src("2026-12-11", "a"));
    localStorage.setItem("enzi:v1:hsn-codes", "[]");
    const cn = await issueCreditNote(inv, [tee], "2026-12-12");
    expect(cn.lines[0]).toMatchObject({ hsn: "6109", rate: 18 });
  });

  it("two invoice lines with the same SKU at different rates: the credit uses the first line's HSN and rate", async () => {
    const inv = await issueTaxInvoice(src("2026-12-11", "dup", { lines: [{ ...tee, unitPrice: 999 }, { ...tee, hsn: "4202", unitPrice: 999 }] }));
    expect(inv.lines.map((l) => l.rate)).toEqual([5, 18]);
    const cn = await issueCreditNote(inv, [{ ...tee, hsn: "4202", unitPrice: 999 }], "2026-12-12");
    expect(cn.lines[0]).toMatchObject({ hsn: "6109", rate: 5 });
  });
});

describe("AC5: credit-note refusals keep their order", () => {
  it("an invoice that was not issued is refused first, even with an empty master", async () => {
    const inv = await issueTaxInvoice(src("2026-12-11", "a"));
    localStorage.setItem("enzi:v1:hsn-codes", "[]");
    await expect(issueCreditNote({ ...inv, id: "tin-nope" }, [tee], "2026-12-12")).rejects.toMatchObject({ fieldErrors: { _: [`Invoice ${inv.number} was not issued here`] } });
  });

  it("a date before the invoice is refused before an over-credit, and nothing is saved", async () => {
    const inv = await issueTaxInvoice(src("2026-12-11", "a"));
    await expect(issueCreditNote(inv, [{ ...tee, qty: 5, hsn: "6111" }], "2026-12-10")).rejects.toMatchObject({ fieldErrors: { _: ["A credit note cannot be dated before its invoice"] } });
    await expect(issueCreditNote(inv, [{ ...tee, qty: 5, hsn: "6111" }], "2026-12-12")).rejects.toMatchObject({ fieldErrors: { _: ["Cannot credit 5 of sku-1: only 1 left to credit"] } });
    expect(await notes()).toHaveLength(0);
  });
});
