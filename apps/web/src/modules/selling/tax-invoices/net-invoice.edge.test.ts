// E25.3 edge cases: issuing and crediting business invoices (R4, R6 to R8, R15); web and till documents stay as they were. Amounts worked out by hand.
import { gstByRateHsn } from "@enzi/domain/sales/gst-summary";
import { beforeEach, describe, expect, it } from "vitest";
import { hsnRepo } from "@/src/modules/stock/tax/data";
import { creditNoteRepo, invoiceProblem, issueCreditNote, issueTaxInvoice, taxInvoiceRepo, type InvoiceSource, type SourceLine } from "./data";

const tee: SourceLine = { skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 3, unitPrice: 333.33 };
const src = (refId: string, over: Partial<InvoiceSource> = {}): InvoiceSource => ({
  series: "B",
  locationId: "loc-bhiwandi",
  date: "2026-12-19",
  recipient: { name: "Sample Traders", address: "Pune, Maharashtra" },
  placeOfSupplyState: "MH",
  lines: [tee],
  refType: "business-delivery",
  refId,
  netPrices: true,
  customerId: "bc-1",
  dueOn: "2027-01-18",
  ...over,
});
/** A web invoice: the same source without anything the business one adds. */
const web = (refId: string, over: Partial<InvoiceSource> = {}): InvoiceSource => {
  const { netPrices: _n, customerId: _c, dueOn: _d, ...rest } = src(refId);
  return { ...rest, series: "W", refType: "shipment", ...over };
};
const invoices = async () => (await taxInvoiceRepo.list({ pageSize: 1000 })).items;
const notes = async () => (await creditNoteRepo.list({ pageSize: 1000 })).items;
const paise = (n: number) => Math.round(n * 100);
const sum = (docs: { totals: Record<string, number> }[], k: string) => docs.reduce((a, d) => a + paise(d.totals[k]!), 0) / 100;

/** 6109 becomes flat 5% from 1 Apr 2027. */
async function changeTeeRate() {
  const hsn = (await hsnRepo.list({ pageSize: 1000 })).items.find((h) => h.code === "6109")!;
  await hsnRepo.update(hsn.id, { rates: [...hsn.rates, { from: "2027-04-01", rule: { kind: "flat", rate: 5 } }] } as never);
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:tax-invoices", "[]");
  localStorage.setItem("enzi:v1:credit-notes", "[]");
});

describe("business invoice", () => {
  it("section 4: 100 tees at 800 are 84,000, and 10 back are 8,000 + 200 + 200 = 8,400", async () => {
    const inv = await issueTaxInvoice(src("d1", { lines: [{ ...tee, qty: 100, unitPrice: 800 }] }));
    expect(inv.totals).toEqual({ taxable: 80000, cgst: 2000, sgst: 2000, igst: 0, total: 84000 });
    const note = await issueCreditNote(inv, [{ ...tee, qty: 10, unitPrice: 800 }], "2026-12-20");
    expect(note.totals).toEqual({ taxable: 8000, cgst: 200, sgst: 200, igst: 0, total: 8400 });
  });

  it("lines at 5% and 18% are taxed line by line and the totals are the sum of the lines", async () => {
    const inv = await issueTaxInvoice(src("d1", { lines: [tee, { ...tee, skuId: "sku-2", qty: 1, unitPrice: 2500.01 }] }));
    expect(inv.lines[1]).toMatchObject({ rate: 18, taxable: 2500.01, cgst: 225, sgst: 225, total: 2950.01 });
    expect(inv.totals).toEqual({ taxable: 3500, cgst: 250, sgst: 250, igst: 0, total: 4000 });
  });

  it("the rate is the one on the invoice date; a return after the change keeps the invoice's 18%", async () => {
    await changeTeeRate();
    const dear = { ...tee, qty: 2, unitPrice: 3000 };
    const old = await issueTaxInvoice(src("d1", { date: "2027-03-31", lines: [dear] }));
    const next = await issueTaxInvoice(src("d2", { date: "2027-04-01", lines: [dear] }));
    expect([old.totals.total, next.totals.total]).toEqual([7080, 6300]);
    const note = await issueCreditNote(old, [{ ...dear, qty: 1 }], "2027-04-02");
    expect(note.lines[0]).toMatchObject({ rate: 18, taxable: 3000, cgst: 270, sgst: 270, total: 3540 });
  });

  it("each financial year has its own numbers, apart from the web series; a return in the new year uses that year's CN series", async () => {
    await issueTaxInvoice(web("w1"));
    const a = await issueTaxInvoice(src("d1", { date: "2027-03-31" }));
    const b = await issueTaxInvoice(src("d2", { date: "2027-04-01" }));
    const c = await issueTaxInvoice(src("d3", { date: "2027-03-31" }));
    expect([a, b, c].map((i) => i.number)).toEqual(["MH-B-2627-000001", "MH-B-2728-000001", "MH-B-2627-000002"]);
    const note = await issueCreditNote(a, [{ ...tee, qty: 1 }], "2027-04-01");
    expect(note).toMatchObject({ number: "MH-CN-2728-00001", originalInvoiceNumber: "MH-B-2627-000001", originalInvoiceDate: "2027-03-31" });
  });

  it("a due date that is not YYYY-MM-DD is refused and uses no number", async () => {
    await expect(issueTaxInvoice(src("d1", { dueOn: "18 Jan 2027" }))).rejects.toThrow();
    expect((await issueTaxInvoice(src("d1"))).number).toBe("MH-B-2627-000001");
  });
});

describe("one delivery, one invoice", () => {
  it("two saves at once, and a later one with other lines, all get the first invoice", async () => {
    const [a, b] = await Promise.all([issueTaxInvoice(src("BO-000001-1")), issueTaxInvoice(src("BO-000001-1"))]);
    const later = await issueTaxInvoice(src("BO-000001-1", { date: "2026-12-20", lines: [{ ...tee, qty: 9 }] }));
    expect([b!.id, later.id]).toEqual([a!.id, a!.id]);
    expect(later.totals.total).toBe(1049.99);
    expect(await invoices()).toHaveLength(1);
  });

  it("different deliveries at once get their own invoice and number, also when one id starts with the other", async () => {
    const made = await Promise.all(["BO-000001-1", "BO-000001-10", "BO-000002-1"].map((id) => issueTaxInvoice(src(id))));
    expect(made.map((i) => i.number)).toEqual(["MH-B-2627-000001", "MH-B-2627-000002", "MH-B-2627-000003"]);
  });
});

describe("goods back on a business invoice", () => {
  it("to another state: IGST 16.67, 16.67, 16.66 and no CGST or SGST", async () => {
    const inv = await issueTaxInvoice(src("d1", { placeOfSupplyState: "KA" }));
    expect(inv.totals).toEqual({ taxable: 999.99, cgst: 0, sgst: 0, igst: 50, total: 1049.99 });
    for (const day of ["20", "21", "22"]) await issueCreditNote(inv, [{ ...tee, qty: 1 }], `2026-12-${day}`);
    const all = (await notes()).sort((a, b) => a.number.localeCompare(b.number));
    expect(all.map((n) => [n.totals.igst, n.totals.cgst, n.totals.sgst])).toEqual([[16.67, 0, 0], [16.67, 0, 0], [16.66, 0, 0]]);
    expect(sum(all, "total")).toBe(1049.99);
  });

  it("takes the invoice's price, HSN and rate, whatever the caller sends", async () => {
    const inv = await issueTaxInvoice(src("d1"));
    const note = await issueCreditNote(inv, [{ ...tee, hsn: "4202", qty: 1, unitPrice: 5000 }], "2026-12-20");
    expect(note.lines[0]).toMatchObject({ hsn: "6109", rate: 5, taxable: 333.33, cgst: 8.33, sgst: 8.34, total: 350 });
  });

  it("the same SKU on two lines of one note (good and damaged pieces) still adds up to the invoice", async () => {
    const inv = await issueTaxInvoice(src("d1"));
    const note = await issueCreditNote(inv, [{ ...tee, qty: 1 }, { ...tee, qty: 2 }], "2026-12-20");
    expect(note.totals).toEqual(inv.totals);
  });

  it("two returns at once: 1 and 2 of 3 add up exactly, and nothing more can come back", async () => {
    const inv = await issueTaxInvoice(src("d1"));
    const both = await Promise.all([1, 2].map((qty) => issueCreditNote(inv, [{ ...tee, qty }], "2026-12-20")));
    for (const k of ["taxable", "cgst", "sgst", "igst", "total"] as const) expect(sum(both, k), k).toBe(inv.totals[k]);
    expect(both.map((n) => n.number)).toEqual(["MH-CN-2627-00001", "MH-CN-2627-00002"]);
    await expect(issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-21")).rejects.toMatchObject({ fieldErrors: { _: ["Cannot credit 1 of sku-1: only 0 left to credit"] } });
    expect(await notes()).toHaveLength(2);
  });

  it("returns on one delivery do not use up another delivery of the same SKU", async () => {
    const a = await issueTaxInvoice(src("d1"));
    const b = await issueTaxInvoice(src("d2"));
    await issueCreditNote(a, [tee], "2026-12-20");
    expect((await issueCreditNote(b, [tee], "2026-12-20")).totals).toEqual(b.totals);
  });

  it("the GST summary of an invoice with everything returned is zero", async () => {
    const inv = await issueTaxInvoice(src("d1"));
    for (const day of ["20", "21", "22"]) await issueCreditNote(inv, [{ ...tee, qty: 1 }], `2026-12-${day}`);
    const { totals } = gstByRateHsn(await invoices(), await notes(), { from: "2026-12-01", to: "2026-12-31" });
    expect(totals).toEqual({ qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 });
  });
});

describe("AC2: web and till are unchanged to the paisa", () => {
  it.each([
    ["web", {}, "MH-W-2627-000001"],
    ["till", { series: "BD", locationId: "loc-store-bandra", refType: "pos-sale" }, "MH-BD-2627-00001"],
  ] as [string, Partial<InvoiceSource>, string][])("%s: 3 x 333.33 includes the GST, and each piece back is worked out from its price", async (_name, over, number) => {
    const inv = await issueTaxInvoice(web("s1", over));
    expect(inv.number).toBe(number);
    expect(inv.totals).toEqual({ taxable: 952.37, cgst: 23.81, sgst: 23.81, igst: 0, total: 999.99 });
    expect(Object.keys(inv)).not.toEqual(expect.arrayContaining(["customerId"]));
    expect(Object.keys(inv)).not.toEqual(expect.arrayContaining(["dueOn"]));
    for (const day of ["20", "21", "22"]) {
      const note = await issueCreditNote(inv, [{ ...tee, qty: 1 }], `2026-12-${day}`);
      expect(note.totals).toEqual({ taxable: 317.46, cgst: 7.93, sgst: 7.94, igst: 0, total: 333.33 });
    }
  });

  it("the web rate still follows the price with GST: 2,625.00 is 5% and 2,625.01 is 18%", async () => {
    const inv = await issueTaxInvoice(web("s1", { lines: [{ ...tee, unitPrice: 2625 }, { ...tee, skuId: "sku-2", unitPrice: 2625.01 }] }));
    expect(inv.lines.map((l) => l.rate)).toEqual([5, 18]);
  });
});

describe("invoiceProblem", () => {
  it.each([
    ["an unknown HSN", { lines: [tee, { ...tee, skuId: "sku-2", hsn: "9999" }] }, "HSN 9999 is not in the tax master, so it cannot be taxed. Add it in Tax master first."],
    ["no rate on the date", { date: "2017-06-30" }, "HSN 6109 has no GST rate on 30 Jun 2017."],
    ["series B from a store", { locationId: "loc-store-bandra" }, "Series B cannot be issued from loc-store-bandra"],
    ["a till series from Bhiwandi", { series: "BD" }, "Series BD cannot be issued from loc-bhiwandi"],
  ] as [string, Partial<InvoiceSource>, string][])("%s: names what issuing refuses, and no number is used", async (_name, over, sentence) => {
    expect(await invoiceProblem(src("d1", over))).toBe(sentence);
    await expect(issueTaxInvoice(src("d1", over))).rejects.toMatchObject({ fieldErrors: { _: [sentence] } });
    expect((await issueTaxInvoice(src("d1"))).number).toBe("MH-B-2627-000001");
  });

  it("no GSTIN for Bhiwandi is a problem, not a crash", async () => {
    localStorage.setItem("enzi:v1:gst-registrations", "[]");
    expect(await invoiceProblem(src("d1"))).toBe("No GST registration for location loc-bhiwandi");
    await expect(issueTaxInvoice(src("d1"))).rejects.toThrow("No GST registration for location loc-bhiwandi");
  });

  it("asking writes nothing, and a delivery that has its invoice has no problem even when a new one would be refused", async () => {
    expect(await invoiceProblem(src("d1"))).toBeUndefined();
    expect(await invoices()).toHaveLength(0);
    await issueTaxInvoice(src("d1"));
    expect(await invoiceProblem(src("d1", { lines: [{ ...tee, hsn: "9999" }] }))).toBeUndefined();
  });
});
