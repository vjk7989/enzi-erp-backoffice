// S3.2.6 edge cases (seed test updated S3.3.4): issuing tax invoices and credit notes (serialised numbering, GST split, refusals, no edits).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import creditSeed from "@/src/data/seed/selling/credit-notes.json";
import posSeed from "@/src/data/seed/selling/tax-invoices-pos.json";
import webSeed from "@/src/data/seed/selling/tax-invoices-web.json";
import * as data from "./data";
import { creditNoteRepo, issueCreditNote, issueTaxInvoice, STORE_SERIES, taxInvoiceRepo, type InvoiceSource, type SourceLine } from "./data";

const tee: SourceLine = { skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 2, unitPrice: 1050 };
const src = (over: Partial<InvoiceSource> = {}): InvoiceSource => ({
  series: "W",
  locationId: "loc-bhiwandi",
  date: "2026-12-11",
  recipient: { name: "Asha Rao", address: "12 MG Road, Pune" },
  placeOfSupplyState: "MH",
  lines: [tee],
  refType: "sales-order",
  refId: "o1",
  ...over,
});
const paise = (n: number) => Math.round(n * 100);
const invoices = async () => (await taxInvoiceRepo.list({ pageSize: 1000 })).items;
const notes = async () => (await creditNoteRepo.list({ pageSize: 1000 })).items;

// S3.3.5 seeds the till invoices; these tests count numbers from an empty register.
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:tax-invoices", "[]");
  localStorage.setItem("enzi:v1:credit-notes", "[]"); // S3.4.1 seeds credit note MH-CN-2627-00001; these tests number from an empty register
});
afterEach(() => vi.useRealTimers());

describe("seeds", () => {
  it("the web seed (S3.3.4) holds only the 16 shipment invoices of series W; the credit-note seed (S3.4.1) holds only RET-000001's MH-CN-2627-00001; the till seed (S3.3.5) holds only pos-sale invoices", () => {
    expect(webSeed).toHaveLength(16);
    expect(webSeed.every((i) => i.refType === "shipment" && i.number.startsWith("MH-W-2627-"))).toBe(true);
    expect(posSeed.length).toBeGreaterThan(0);
    expect(posSeed.every((i) => i.refType === "pos-sale")).toBe(true);
    expect(creditSeed.map((c) => [c.id, c.number, c.originalInvoiceNumber])).toEqual([["cn-seed-01", "MH-CN-2627-00001", "MH-W-2627-000001"]]);
  });
  it("a reset register starts empty and an unknown id reads as undefined", async () => {
    expect((await taxInvoiceRepo.list()).total).toBe(0);
    expect((await creditNoteRepo.list()).total).toBe(0);
    expect(await taxInvoiceRepo.get("tin-nope")).toBeUndefined();
    expect(await creditNoteRepo.get("")).toBeUndefined();
  });
});

describe("no update or delete", () => {
  it("the module exports no function that edits or removes a document", () => {
    const names = Object.keys(data).filter((k) => /^(update|delete|remove|edit|void|cancel)|(Update|Delete|Remove|Edit|Void|Cancel)/.test(k));
    expect(names).toEqual([]);
  });
  it("the repos carry no create, update, delete or remove either", () => {
    for (const repo of [taxInvoiceRepo, creditNoteRepo] as Record<string, unknown>[]) {
      for (const m of ["create", "update", "delete", "remove"]) expect(repo[m]).toBeUndefined();
    }
  });
});

describe("store series", () => {
  it("maps the four stores to BD, KM, IN, JH", () => {
    expect(STORE_SERIES).toEqual({ "loc-store-bandra": "BD", "loc-store-khan": "KM", "loc-store-indira": "IN", "loc-store-jubilee": "JH" });
  });
  it.each([
    ["loc-store-bandra", "MH", "MH-BD-2627-00001"],
    ["loc-store-khan", "DL", "DL-KM-2627-00001"],
    ["loc-store-indira", "KA", "KA-IN-2627-00001"],
    ["loc-store-jubilee", "TG", "TG-JH-2627-00001"],
  ] as const)("%s issues its first till invoice under its own GSTIN", async (locationId, state, number) => {
    const inv = await issueTaxInvoice(src({ locationId, series: STORE_SERIES[locationId], placeOfSupplyState: state, refType: "till-sale", refId: locationId }));
    expect(inv.number).toBe(number);
    expect(inv.number).toHaveLength(16);
    expect(inv.supplierGstin.slice(0, 2)).toBe(inv.placeOfSupply.stateCode);
  });
});

describe("stored fields", () => {
  it("an invoice keeps refType, refId and ISO createdAt / updatedAt", async () => {
    const inv = await issueTaxInvoice(src({ refType: "shipment", refId: "shp-9" }));
    expect(inv).toMatchObject({ refType: "shipment", refId: "shp-9" });
    expect(new Date(inv.createdAt).toISOString()).toBe(inv.createdAt);
    expect(inv.updatedAt).toBe(inv.createdAt);
    expect(await taxInvoiceRepo.get(inv.id)).toEqual(inv);
  });
  it("a credit note keeps stamps and no refType", async () => {
    const cn = await issueCreditNote(await issueTaxInvoice(src()), [{ ...tee, qty: 1 }], "2026-12-12");
    expect(cn.createdAt).toEqual(expect.any(String));
    expect(cn.updatedAt).toEqual(expect.any(String));
    expect("refType" in cn).toBe(false);
    expect(await creditNoteRepo.get(cn.id)).toEqual(cn);
  });
});

describe("serialised numbering", () => {
  it("two different invoices issued at the same moment get consecutive numbers, no duplicates", async () => {
    const [a, b] = await Promise.all([issueTaxInvoice(src({ refId: "a" })), issueTaxInvoice(src({ refId: "b" }))]);
    expect([a.number, b.number].sort()).toEqual(["MH-W-2627-000001", "MH-W-2627-000002"]);
  });
  it("ten invoices at once: ten distinct consecutive numbers", async () => {
    const all = await Promise.all(Array.from({ length: 10 }, (_, i) => issueTaxInvoice(src({ refId: `r${i}` }))));
    const tails = all.map((i) => Number(i.number.slice(-6))).sort((x, y) => x - y);
    expect(tails).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(await invoices()).toHaveLength(10);
  });
  it("the same ref twice at the same moment gives one invoice", async () => {
    const [a, b] = await Promise.all([issueTaxInvoice(src()), issueTaxInvoice(src())]);
    expect(b.id).toBe(a.id);
    expect(await invoices()).toHaveLength(1);
  });
  it("the same ref issued again later returns the existing invoice, even with different lines, and burns no number", async () => {
    const a = await issueTaxInvoice(src());
    const again = await issueTaxInvoice(src({ lines: [{ ...tee, qty: 9 }], date: "2026-12-20" }));
    expect(again).toEqual(a);
    expect((await issueTaxInvoice(src({ refId: "o2" }))).number).toBe("MH-W-2627-000002");
  });
  it("the same refId under another refType is a different invoice", async () => {
    const a = await issueTaxInvoice(src({ refType: "sales-order", refId: "x1" }));
    const b = await issueTaxInvoice(src({ refType: "till-sale", refId: "x1" }));
    expect(b.id).not.toBe(a.id);
  });
  it("refs that only differ by where a colon falls are still two invoices", async () => {
    // the in-flight key is `inv:${refType}:${refId}`, so these two collide while in flight
    const [a, b] = await Promise.all([
      issueTaxInvoice(src({ refType: "sales-order:x", refId: "1" })),
      issueTaxInvoice(src({ refType: "sales-order", refId: "x:1" })),
    ]);
    expect(b.id).not.toBe(a.id);
    expect(b).toMatchObject({ refType: "sales-order", refId: "x:1" });
  });
  it("a refused issue in the queue does not block or skip the next one", async () => {
    const [bad, good] = await Promise.allSettled([issueTaxInvoice(src({ refId: "bad", lines: [] })), issueTaxInvoice(src({ refId: "good" }))]);
    expect(bad.status).toBe("rejected");
    expect(good).toMatchObject({ status: "fulfilled", value: { number: "MH-W-2627-000001" } });
  });
  it("invoices and credit notes issued together never share a number", async () => {
    const inv = await issueTaxInvoice(src());
    const docs = await Promise.all([
      issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12"),
      issueTaxInvoice(src({ refId: "o2" })),
      issueCreditNote(inv, [{ ...tee, qty: 1, description: "other" }], "2026-12-12"),
    ]);
    expect(docs.map((d) => d.number).sort()).toEqual(["MH-CN-2627-00001", "MH-CN-2627-00002", "MH-W-2627-000002"]);
  });
});

describe("financial year", () => {
  it("31 March stays in the old year, 1 April restarts at 1", async () => {
    await issueTaxInvoice(src({ refId: "a", date: "2027-03-30" }));
    const mar31 = await issueTaxInvoice(src({ refId: "b", date: "2027-03-31" }));
    const apr1 = await issueTaxInvoice(src({ refId: "c", date: "2027-04-01" }));
    const apr2 = await issueTaxInvoice(src({ refId: "d", date: "2027-04-02" }));
    expect(mar31.number).toBe("MH-W-2627-000002");
    expect(apr1.number).toBe("MH-W-2728-000001");
    expect(apr2.number).toBe("MH-W-2728-000002");
  });
  it("a back-dated invoice after the new year opens continues the old year's count", async () => {
    await issueTaxInvoice(src({ refId: "a", date: "2027-03-31" }));
    await issueTaxInvoice(src({ refId: "b", date: "2027-04-01" }));
    expect((await issueTaxInvoice(src({ refId: "c", date: "2027-03-31" }))).number).toBe("MH-W-2627-000002");
  });
  it("credit notes restart per year too", async () => {
    const inv = await issueTaxInvoice(src({ date: "2027-03-20" }));
    const a = await issueCreditNote(inv, [{ ...tee, qty: 1 }], "2027-03-31");
    const b = await issueCreditNote(inv, [{ ...tee, qty: 1 }], "2027-04-01");
    expect([a.number, b.number]).toEqual(["MH-CN-2627-00001", "MH-CN-2728-00001"]);
    expect(b).toMatchObject({ originalInvoiceNumber: inv.number, originalInvoiceDate: "2027-03-20" });
  });
  // localToday() reads the machine's zone; pin it to India so these do not depend on where the suite runs.
  const inIndia = async (run: () => Promise<void>) => {
    const tz = process.env.TZ;
    process.env.TZ = "Asia/Kolkata";
    try {
      await run();
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  };
  it("the zone pin works: 19:00Z on 31 March is 1 April local", async () => {
    await inIndia(async () => expect(new Date("2027-03-31T19:00:00Z").getDate()).toBe(1));
  });
  it("the default credit-note date is the date in India: 00:30 IST on 1 April is the new year", () => inIndia(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const inv = await issueTaxInvoice(src({ date: "2027-03-31" }));
    vi.setSystemTime(new Date("2027-03-31T19:00:00Z")); // 2027-04-01 00:30 IST
    const cn = await issueCreditNote(inv, [{ ...tee, qty: 1 }]);
    expect(cn.date).toBe("2027-04-01");
    expect(cn.number).toBe("MH-CN-2728-00001");
  }));
  it("the default credit-note date at midday is that day", () => inIndia(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T06:30:00Z")); // 12:00 IST
    const cn = await issueCreditNote(await issueTaxInvoice(src()), [{ ...tee, qty: 1 }]);
    expect(cn.date).toBe("2026-12-11");
  }));
  it("the default date before the invoice date (23:30 IST the day before) is refused, no number used", () => inIndia(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T18:00:00Z")); // 2026-12-10 23:30 IST
    const inv = await issueTaxInvoice(src({ date: "2026-12-11" }));
    await expect(issueCreditNote(inv, [{ ...tee, qty: 1 }])).rejects.toThrow();
    expect(await notes()).toHaveLength(0);
  }));
});

describe("GSTIN independence", () => {
  it("the CN series under MH and DL counts separately and does not touch W or KM", async () => {
    const mh = await issueTaxInvoice(src({ refId: "a" }));
    const dl = await issueTaxInvoice(src({ refId: "b", series: "KM", locationId: "loc-store-khan", placeOfSupplyState: "DL" }));
    const mhCn = await issueCreditNote(mh, [{ ...tee, qty: 1 }], "2026-12-12");
    const dlCn = await issueCreditNote(dl, [{ ...tee, qty: 1 }], "2026-12-12");
    const mh2 = await issueTaxInvoice(src({ refId: "c" }));
    expect([mh.number, dl.number, mhCn.number, dlCn.number, mh2.number]).toEqual(["MH-W-2627-000001", "DL-KM-2627-00001", "MH-CN-2627-00001", "DL-CN-2627-00001", "MH-W-2627-000002"]);
  });
  it("W issued from a store (Khan Market) is refused and uses no number", async () => {
    await expect(issueTaxInvoice(src({ refId: "b", locationId: "loc-store-khan", placeOfSupplyState: "DL" }))).rejects.toThrow();
    expect(await invoices()).toHaveLength(0);
  });
  it("credit notes count per GSTIN of the original", async () => {
    const mh = await issueTaxInvoice(src({ refId: "a" }));
    const dl = await issueTaxInvoice(src({ refId: "b", series: "KM", locationId: "loc-store-khan", placeOfSupplyState: "DL" }));
    await issueCreditNote(mh, [{ ...tee, qty: 1 }], "2026-12-12");
    const dlCn = await issueCreditNote(dl, [{ ...tee, qty: 1 }], "2026-12-12");
    expect(dlCn.number).toBe("DL-CN-2627-00001");
    expect(dlCn.supplierGstin).toBe(dl.supplierGstin);
  });
  it("HQ and Bhiwandi share the MH W count; Bandra's own BD series is separate", async () => {
    await issueTaxInvoice(src({ refId: "a", locationId: "loc-hq" }));
    expect((await issueTaxInvoice(src({ refId: "b" }))).number).toBe("MH-W-2627-000002");
    expect((await issueTaxInvoice(src({ refId: "c", series: "BD", locationId: "loc-store-bandra" }))).number).toBe("MH-BD-2627-00001");
  });
  it.each([
    ["W", "loc-store-bandra"],
    ["KM", "loc-bhiwandi"],
    ["KM", "loc-store-bandra"],
    ["BD", "loc-store-khan"],
    ["IN", "loc-store-jubilee"],
    ["JH", "loc-hq"],
    ["BD", "loc-nowhere"],
  ] as const)("series %s from %s is refused and uses no number", async (series, locationId) => {
    await expect(issueTaxInvoice(src({ refId: "bad", series, locationId }))).rejects.toThrow();
    expect(await invoices()).toHaveLength(0);
    expect((await issueTaxInvoice(src({ refId: "good" }))).number).toBe("MH-W-2627-000001");
  });
});

describe("place of supply", () => {
  it("same state: CGST + SGST, no IGST, odd paisa to SGST", async () => {
    const inv = await issueTaxInvoice(src({ lines: [{ ...tee, qty: 1, unitPrice: 999 }] }));
    const l = inv.lines[0]!;
    expect(l.igst).toBe(0);
    expect(paise(l.sgst) - paise(l.cgst)).toBeGreaterThanOrEqual(0);
    expect(paise(l.sgst) - paise(l.cgst)).toBeLessThanOrEqual(1);
    expect(paise(l.taxable + l.cgst + l.sgst)).toBe(99900);
  });
  it("same state, qty 3: CGST and SGST of the line differ by at most one paisa (odd paisa to SGST, ADR-034 d3)", async () => {
    const inv = await issueTaxInvoice(src({ lines: [{ ...tee, qty: 3, unitPrice: 999 }] }));
    const l = inv.lines[0]!;
    expect(paise(l.taxable + l.cgst + l.sgst)).toBe(299700);
    expect(paise(l.sgst) - paise(l.cgst)).toBeGreaterThanOrEqual(0);
    expect(paise(l.sgst) - paise(l.cgst)).toBeLessThanOrEqual(1);
  });
  it("another state with no ENZI registration (Haryana): IGST only", async () => {
    const inv = await issueTaxInvoice(src({ placeOfSupplyState: "HR" }));
    expect(inv.placeOfSupply).toEqual({ name: "Haryana", stateCode: "06" });
    expect(inv.totals).toMatchObject({ cgst: 0, sgst: 0, igst: 100, total: 2100 });
  });
  it("a Delhi till sale to a Delhi customer is CGST + SGST under the DL GSTIN", async () => {
    const inv = await issueTaxInvoice(src({ series: "KM", locationId: "loc-store-khan", placeOfSupplyState: "DL" }));
    expect(inv.totals).toMatchObject({ cgst: 50, sgst: 50, igst: 0 });
  });
});

describe("rounding over many lines", () => {
  const lines: SourceLine[] = [
    { skuId: "a", hsn: "6109", description: "Tee", qty: 3, unitPrice: 999 },
    { skuId: "b", hsn: "6203", description: "Jogger", qty: 7, unitPrice: 1049.99 },
    { skuId: "c", hsn: "6110", description: "Hoodie at 5% edge", qty: 1, unitPrice: 2625 },
    { skuId: "d", hsn: "6110", description: "Hoodie over edge", qty: 1, unitPrice: 2625.01 },
    { skuId: "e", hsn: "4202", description: "Bag", qty: 3, unitPrice: 333.33 },
    { skuId: "f", hsn: "6109", description: "Socks", qty: 11, unitPrice: 0.07 },
  ];
  it.each(["MH", "KA"] as const)("place %s: each line adds up, totals equal the sum of the lines", async (state) => {
    const inv = await issueTaxInvoice(src({ lines, placeOfSupplyState: state }));
    for (const [i, l] of inv.lines.entries()) {
      expect(paise(l.taxable) + paise(l.cgst) + paise(l.sgst) + paise(l.igst), l.description).toBe(paise(l.total));
      expect(paise(l.total)).toBe(paise(lines[i]!.unitPrice * lines[i]!.qty));
      for (const v of [l.taxable, l.cgst, l.sgst, l.igst, l.total]) expect(Math.abs(v * 100 - paise(v))).toBeLessThan(1e-6);
    }
    for (const k of ["taxable", "cgst", "sgst", "igst", "total"] as const) {
      expect(paise(inv.totals[k]), k).toBe(inv.lines.reduce((a, l) => a + paise(l[k]), 0));
    }
    expect(paise(inv.totals.taxable) + paise(inv.totals.cgst) + paise(inv.totals.sgst) + paise(inv.totals.igst)).toBe(paise(inv.totals.total));
  });
  it("rates: 5% up to ₹2,625 a piece, 18% above, 18% for non-apparel", async () => {
    const inv = await issueTaxInvoice(src({ lines }));
    expect(inv.lines.map((l) => l.rate)).toEqual([5, 5, 5, 18, 18, 5]);
  });
  it("a free line (price 0) is accepted with all zero (recorded)", async () => {
    const inv = await issueTaxInvoice(src({ lines: [{ ...tee, unitPrice: 0 }] }));
    expect(inv.totals).toEqual({ taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 });
  });
});

describe("invalid source: refused, no number consumed", () => {
  const cases: [string, Partial<InvoiceSource>][] = [
    ["unknown location", { locationId: "loc-nowhere" }],
    ["unknown place-of-supply state", { placeOfSupplyState: "XX" as never }],
    ["qty 0", { lines: [{ ...tee, qty: 0 }] }],
    ["negative qty", { lines: [{ ...tee, qty: -1 }] }],
    ["fractional qty", { lines: [{ ...tee, qty: 1.5 }] }],
    ["negative price", { lines: [{ ...tee, unitPrice: -10 }] }],
    ["NaN price", { lines: [{ ...tee, unitPrice: Number.NaN }] }],
    ["no lines", { lines: [] }],
    ["empty description", { lines: [{ ...tee, description: "" }] }],
    ["empty HSN", { lines: [{ ...tee, hsn: "" }] }],
    ["empty refId", { refId: "" }],
    ["empty refType", { refType: "" }],
    ["empty customer name", { recipient: { name: "", address: "x" } }],
    ["bad customer GSTIN", { recipient: { name: "B2B", address: "x", gstin: "27BAD" } }],
    ["bad date", { date: "11/12/2026" }],
  ];
  it.each(cases)("%s", async (_, over) => {
    await expect(issueTaxInvoice(src({ refId: "bad", ...over }))).rejects.toThrow();
    expect(await invoices()).toHaveLength(0);
    expect((await issueTaxInvoice(src({ refId: "good" }))).number).toBe("MH-W-2627-000001");
  });
  it("a refused ref can be issued once fixed", async () => {
    await expect(issueTaxInvoice(src({ lines: [{ ...tee, qty: 0 }] }))).rejects.toThrow();
    expect((await issueTaxInvoice(src())).totals.total).toBe(2100);
  });
});

describe("credit notes", () => {
  const two: SourceLine[] = [tee, { skuId: "sku-2", hsn: "6110", description: "Shift Hoodie L", qty: 1, unitPrice: 3999 }];

  it("a credit note for part of the lines covers only those lines", async () => {
    const inv = await issueTaxInvoice(src({ lines: two }));
    const cn = await issueCreditNote(inv, [two[1]!], "2026-12-12");
    expect(cn.lines).toHaveLength(1);
    expect(cn.lines[0]).toMatchObject({ description: "Shift Hoodie L", rate: 18 });
    expect(cn.totals.total).toBe(3999);
  });
  it("two partial credit notes on one invoice get consecutive numbers and both cite it", async () => {
    const inv = await issueTaxInvoice(src({ lines: two }));
    const a = await issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12");
    const b = await issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12");
    expect([a.number, b.number]).toEqual(["MH-CN-2627-00001", "MH-CN-2627-00002"]);
    expect([a.originalInvoiceNumber, b.originalInvoiceNumber]).toEqual([inv.number, inv.number]);
    expect(await notes()).toHaveLength(2);
  });
  it("the same credit note double-clicked (same moment) is issued once", async () => {
    const inv = await issueTaxInvoice(src());
    const [a, b] = await Promise.all([issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12"), issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12")]);
    expect(b.id).toBe(a.id);
    expect(await notes()).toHaveLength(1);
  });
  it("keeps the original's place of supply, GSTIN, address and customer, not the store's state", async () => {
    const inv = await issueTaxInvoice(src({ series: "KM", locationId: "loc-store-khan", placeOfSupplyState: "HR", recipient: { name: "Ravi", address: "Gurugram" } }));
    const cn = await issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12");
    expect(cn).toMatchObject({ supplierGstin: inv.supplierGstin, supplierAddress: inv.supplierAddress, recipient: inv.recipient, placeOfSupply: inv.placeOfSupply });
    expect(cn.totals).toMatchObject({ cgst: 0, sgst: 0, igst: 50 });
    expect(cn.number).toBe("DL-CN-2627-00001");
  });
  it("an intra-state invoice gives a CGST + SGST credit note", async () => {
    const cn = await issueCreditNote(await issueTaxInvoice(src()), [{ ...tee, qty: 1 }], "2026-12-12");
    expect(cn.totals).toMatchObject({ cgst: 25, sgst: 25, igst: 0, total: 1050 });
  });
  const refusedNoNumber = async (inv: Awaited<ReturnType<typeof issueTaxInvoice>>, run: () => Promise<unknown>) => {
    await expect(run()).rejects.toThrow();
    expect(await notes()).toHaveLength(0);
    expect((await issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12")).number).toBe("MH-CN-2627-00001");
  };
  it("a credit note larger than the invoice is refused and uses no number", async () => {
    const inv = await issueTaxInvoice(src());
    await refusedNoNumber(inv, () => issueCreditNote(inv, [{ ...tee, qty: 3 }], "2026-12-12"));
  });
  it("a credit note for the whole invoice is fine", async () => {
    const inv = await issueTaxInvoice(src());
    await expect(issueCreditNote(inv, [tee], "2026-12-12")).resolves.toMatchObject({ totals: { total: inv.totals.total } });
  });
  it("a SKU that was not on the invoice is refused", async () => {
    const inv = await issueTaxInvoice(src());
    await refusedNoNumber(inv, () => issueCreditNote(inv, [{ ...tee, skuId: "sku-other", qty: 1 }], "2026-12-12"));
  });
  it("the same SKU split over two lines in one note counts together", async () => {
    const inv = await issueTaxInvoice(src());
    await refusedNoNumber(inv, () => issueCreditNote(inv, [{ ...tee, qty: 2 }, { ...tee, qty: 1, description: "again" }], "2026-12-12"));
  });
  it("two partial notes reaching exactly the invoiced qty are fine; one more piece is refused and uses no number", async () => {
    const inv = await issueTaxInvoice(src({ lines: [{ ...tee, qty: 3 }] }));
    const a = await issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12");
    const b = await issueCreditNote(inv, [{ ...tee, qty: 2 }], "2026-12-13");
    expect([a.number, b.number]).toEqual(["MH-CN-2627-00001", "MH-CN-2627-00002"]);
    await expect(issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-14")).rejects.toThrow();
    expect(await notes()).toHaveLength(2);
    const other = await issueTaxInvoice(src({ refId: "o2" }));
    expect((await issueCreditNote(other, [{ ...tee, qty: 1 }], "2026-12-14")).number).toBe("MH-CN-2627-00003");
  });
  it("two partial notes for the last piece at the same moment: only one is issued", async () => {
    const inv = await issueTaxInvoice(src({ lines: [{ ...tee, qty: 1 }] }));
    const res = await Promise.allSettled([
      issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12"),
      issueCreditNote(inv, [{ ...tee, qty: 1, description: "second click" }], "2026-12-12"),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await notes()).toHaveLength(1);
  });
  it("a credit note for an invoice that was never issued is refused and uses no number", async () => {
    const inv = await issueTaxInvoice(src());
    await refusedNoNumber(inv, () => issueCreditNote({ ...inv, id: "tin-ghost" }, [{ ...tee, qty: 1 }], "2026-12-12"));
  });
  it("a credit note whose original no longer exists in the store (cleared) is refused", async () => {
    const inv = await issueTaxInvoice(src());
    localStorage.clear();
    await expect(issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12")).rejects.toThrow();
    expect((await notes()).map((c) => c.id)).toEqual(["cn-seed-01"]); // a cleared store falls back to the seed (S3.4.1); nothing new is stored
  });
  it("a stored id with a mismatched number is refused", async () => {
    const inv = await issueTaxInvoice(src());
    await refusedNoNumber(inv, () => issueCreditNote({ ...inv, number: "MH-W-2627-999999" }, [{ ...tee, qty: 1 }], "2026-12-12"));
  });
  it("a tampered place of supply on the passed original is ignored: the stored invoice's state wins", async () => {
    const inv = await issueTaxInvoice(src());
    const cn = await issueCreditNote({ ...inv, placeOfSupply: { name: "Delhi", stateCode: "07" } }, [{ ...tee, qty: 1 }], "2026-12-12");
    expect(cn.placeOfSupply).toEqual(inv.placeOfSupply);
    expect(cn.totals.igst).toBe(0);
  });
  it("a credit note for an original with an unknown GSTIN is refused and stores nothing", async () => {
    const inv = await issueTaxInvoice(src());
    await expect(issueCreditNote({ ...inv, supplierGstin: "99ZZZZZ9999Z1Z9" }, [{ ...tee, qty: 1 }], "2026-12-12")).rejects.toThrow();
    expect(await notes()).toHaveLength(0);
  });
  it.each<[string, SourceLine[]]>([
    ["no lines", []],
    ["qty 0", [{ ...tee, qty: 0 }]],
    ["negative price", [{ ...tee, unitPrice: -1 }]],
  ])("a credit note with %s is refused and burns no number", async (_, lines) => {
    const inv = await issueTaxInvoice(src());
    await expect(issueCreditNote(inv, lines, "2026-12-12")).rejects.toThrow();
    expect((await issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-12")).number).toBe("MH-CN-2627-00001");
  });
  it("a credit note dated before its invoice is refused and uses no number", async () => {
    const inv = await issueTaxInvoice(src({ date: "2026-12-11" }));
    await refusedNoNumber(inv, () => issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-10"));
  });
  it("a credit note dated the same day as its invoice is fine", async () => {
    const inv = await issueTaxInvoice(src({ date: "2026-12-11" }));
    await expect(issueCreditNote(inv, [{ ...tee, qty: 1 }], "2026-12-11")).resolves.toMatchObject({ date: "2026-12-11" });
  });
});
