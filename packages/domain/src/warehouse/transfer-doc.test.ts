import { describe, expect, it } from "vitest";

import type { HsnCode } from "../product/hsn";
import { GST_REGISTRATIONS } from "../sales/gst";
import type { Transfer } from "../stock/transfer";
import hsnSeed from "../../../../apps/web/src/data/seed/stock/hsn-codes.json";
import styleSeed from "../../../../apps/web/src/data/seed/stock/styles.json";
import requestedSeed from "../../../../apps/web/src/data/seed/warehouse/transfers-requested.json";
import {
  buildTransferDoc,
  dispatchDocProblem,
  docGstins,
  ewbMissing,
  ewbProblem,
  TransferDocSchema,
  transferDocNumber,
  TRANSFER_DOC_THRESHOLD,
  type TransferDoc,
} from "./transfer-doc";

const TODAY = "2026-12-20";
const styles = styleSeed as never as { code: string; cost: number; hsn: string }[];
const hsn = hsnSeed as never as HsnCode[];
const requested = requestedSeed as never as Transfer[];

/** The seeded request, picked in full. */
const picked = (number: string, over: Partial<Transfer> = {}): Transfer => {
  const t = requested.find((x) => x.number === number)!;
  return { ...t, status: "picked", lines: t.lines.map((l) => ({ ...l, pickedQty: l.qty })), ...over };
};
const build = (t: Transfer, existingNumbers: string[] = [], over: Partial<Parameters<typeof buildTransferDoc>[0]> = {}) =>
  buildTransferDoc({ transfer: t, registrations: GST_REGISTRATIONS, styles, hsn, today: TODAY, existingNumbers, madeBy: "Test Warehouse", ...over });
const made = (t: Transfer, existingNumbers: string[] = []) => {
  const r = build(t, existingNumbers);
  if (!r.ok) throw new Error(r.error);
  return r.doc;
};
const err = (r: ReturnType<typeof build>) => (r.ok ? "no error" : r.error);

describe("docGstins", () => {
  const gstinsOf = (t: Pick<Transfer, "fromLocationId" | "toLocationId">) => {
    const r = docGstins(t, GST_REGISTRATIONS);
    return r && [r.from.gstin, r.to.gstin];
  };
  it("TR-000005 to Khan Market, TR-000006 to Indiranagar, TR-000007 to Jubilee cross GSTINs", () => {
    expect(gstinsOf(requested.find((t) => t.number === "TR-000005")!)).toEqual(["27AAEZD1234A1Z5", "07AAEZD1234A1Z6"]);
    expect(gstinsOf(requested.find((t) => t.number === "TR-000006")!)).toEqual(["27AAEZD1234A1Z5", "29AAEZD1234A1Z3"]);
    expect(gstinsOf(requested.find((t) => t.number === "TR-000007")!)).toEqual(["27AAEZD1234A1Z5", "36AAEZD1234A1Z8"]);
  });
  it("Bhiwandi to Bandra shares the GSTIN", () => expect(docGstins({ fromLocationId: "loc-bhiwandi", toLocationId: "loc-store-bandra" }, GST_REGISTRATIONS)).toBeNull());
  it("a site with no registration gives null, at either end", () => {
    expect(docGstins({ fromLocationId: "loc-bhiwandi", toLocationId: "loc-kavya" }, GST_REGISTRATIONS)).toBeNull();
    expect(docGstins({ fromLocationId: "loc-kavya", toLocationId: "loc-store-khan" }, GST_REGISTRATIONS)).toBeNull();
  });
});

describe("buildTransferDoc: value and IGST in paise", () => {
  it("TR-000005: 3 lines, taxable 22,680, IGST 1,134, total 23,814", () => {
    const d = made(picked("TR-000005"));
    expect(d.lines).toHaveLength(3);
    expect(d.lines.map((l) => [l.qty, l.rate, l.gstPct, l.taxable, l.igst])).toEqual([[8, 820, 5, 6560, 328], [6, 820, 5, 4920, 246], [10, 1120, 5, 11200, 560]]);
    expect([d.taxable, d.igst, d.total]).toEqual([22680, 1134, 23814]);
    expect(d).toMatchObject({ kind: "tax-invoice", date: TODAY, transferNumber: "TR-000005", number: "ST27-000001", ewb: {}, madeBy: "Test Warehouse" });
    expect(d.from).toMatchObject({ gstin: "27AAEZD1234A1Z5", stateCode: "27", locationId: "loc-bhiwandi" });
    expect(d.to).toMatchObject({ gstin: "07AAEZD1234A1Z6", state: "DL", locationId: "loc-store-khan" });
  });
  it("TR-000006 and TR-000007 totals", () => {
    const six = made(picked("TR-000006"));
    expect([six.taxable, six.igst, six.total]).toEqual([28200, 1410, 29610]);
    const seven = made(picked("TR-000007"));
    expect([seven.taxable, seven.igst, seven.total]).toEqual([24920, 1246, 26166]);
  });
  it("the e2e transfer, Flex Jogger charcoal S x 50, is 56,000 + 2,800 = 58,800", () => {
    const t = picked("TR-000005", { lines: [{ skuId: "sku-flex-jogger-charcoal-s", qty: 50, pickedQty: 50 }] });
    const d = made(t);
    expect([d.taxable, d.igst, d.total]).toEqual([56000, 2800, 58800]);
  });
  it("only picked pieces count: lines with pickedQty 0 or none are left out, short picks use the picked quantity", () => {
    const t = picked("TR-000005");
    t.lines[0] = { ...t.lines[0]!, pickedQty: 0 };
    t.lines[1] = { ...t.lines[1]!, pickedQty: 5 };
    const d = made(t);
    expect(d.lines.map((l) => [l.skuId, l.qty])).toEqual([["sku-pace-tee-bone-m", 5], ["sku-flex-jogger-charcoal-s", 10]]);
    expect(d.taxable).toBe(5 * 820 + 11200);
  });
  it("a style above the band limit gets the high rate; a flat rule uses its rate", () => {
    const dear = [...styles, { code: "luxe-coat", cost: 2600, hsn: "6103" }, { code: "tote", cost: 500, hsn: "4202" }];
    const t = picked("TR-000005", { lines: [{ skuId: "sku-luxe-coat-black-m", qty: 2, pickedQty: 2 }, { skuId: "sku-tote-tan-m", qty: 3, pickedQty: 3 }] });
    const r = build(t, [], { styles: dear });
    if (!r.ok) throw new Error(r.error);
    expect(r.doc.lines.map((l) => [l.gstPct, l.taxable, l.igst])).toEqual([[18, 5200, 936], [18, 1500, 270]]);
    const edge = build(picked("TR-000005", { lines: [{ skuId: "sku-luxe-coat-black-m", qty: 1, pickedQty: 1 }] }), [], { styles: [{ code: "luxe-coat", cost: 2500, hsn: "6103" }] });
    if (!edge.ok) throw new Error(edge.error);
    expect(edge.doc.lines[0]!.gstPct).toBe(5);
  });
  it("rounds the IGST of each line to the paisa", () => {
    const odd = [{ code: "odd", cost: 33.33, hsn: "6103" }];
    const r = build(picked("TR-000005", { lines: [{ skuId: "sku-odd-red-m", qty: 3, pickedQty: 3 }] }), [], { styles: odd });
    if (!r.ok) throw new Error(r.error);
    expect([r.doc.taxable, r.doc.igst, r.doc.total]).toEqual([99.99, 5, 104.99]);
  });
  it("the sentences: not picked, no style, HSN missing from the master, no rate on the date", () => {
    expect(err(build(requested.find((t) => t.number === "TR-000005")!))).toBe("Pick TR-000005 first. The tax invoice uses the picked pieces.");
    expect(err(build(picked("TR-000005", { lines: [{ skuId: "sku-ghost-red-m", qty: 1, pickedQty: 1 }] })))).toBe("sku-ghost-red-m has no style, so its value is unknown.");
    expect(err(build(picked("TR-000005", { lines: [{ skuId: "garbage", qty: 1, pickedQty: 1 }] })))).toBe("garbage has no style, so its value is unknown.");
    expect(err(build(picked("TR-000005"), [], { hsn: hsn.filter((h) => h.code !== "6109") }))).toBe("HSN 6109 of pace-tee is not in the tax master.");
    expect(err(build(picked("TR-000005"), [], { today: "2017-06-30" }))).toBe("HSN 6109 has no GST rate on 30 Jun 2017.");
  });
  it("a same-GSTIN transfer is refused", () => {
    const t = picked("TR-000005", { toLocationId: "loc-store-bandra" });
    expect(err(build(t))).toBe("TR-000005 stays inside one GSTIN, so it needs no tax invoice.");
  });
  it("a transfer with nothing picked is refused", () => {
    const t = picked("TR-000005");
    t.lines = t.lines.map((l) => ({ ...l, pickedQty: 0 }));
    expect(err(build(t))).toBe("Nothing was picked on TR-000005, so there is nothing to invoice.");
  });
});

describe("numbers", () => {
  it("run ST27-000001, ST27-000002 and never mix with another GSTIN's series", () => {
    expect(transferDocNumber("27", [])).toBe("ST27-000001");
    expect(transferDocNumber("27", ["ST27-000001"])).toBe("ST27-000002");
    expect(transferDocNumber("27", ["ST07-000005", "ST27-000001"])).toBe("ST27-000002");
    expect(transferDocNumber("07", ["ST27-000001", "ST27-000002"])).toBe("ST07-000001");
  });
  it("a built document takes the next number of the sender's series", () => {
    expect(made(picked("TR-000005"), ["ST27-000001", "ST27-000002", "ST07-000009"]).number).toBe("ST27-000003");
  });
});

describe("ewbProblem", () => {
  const ok = (input: Parameters<typeof ewbProblem>[0]) => {
    const r = ewbProblem(input);
    if (!r.ok) throw new Error(r.error);
    return r.ewb;
  };
  const bad = (input: Parameters<typeof ewbProblem>[0]) => {
    const r = ewbProblem(input);
    return r.ok ? "no error" : r.error;
  };
  it("cleans the vehicle number: 'mh 04-ab 1234' is MH04AB1234", () => expect(ok({ vehicleNo: "mh 04-ab 1234" })).toEqual({ vehicleNo: "MH04AB1234" }));
  it("accepts the short forms", () => {
    expect(bad({ vehicleNo: "MH1234" })).toBe("Enter the vehicle number like MH04AB1234.");
    expect(ok({ vehicleNo: "MH4AB1234" })).toEqual({ vehicleNo: "MH4AB1234" });
  });
  it("empty input is fine and gives nothing", () => {
    expect(ok({})).toEqual({});
    expect(ok({ vehicleNo: " ", distanceKm: "", ewbNo: "  ", transporter: "" })).toEqual({});
  });
  it("refuses a bad vehicle number", () => {
    expect(bad({ vehicleNo: "1234" })).toBe("Enter the vehicle number like MH04AB1234.");
    expect(bad({ vehicleNo: "MH04AB12345" })).toBe("Enter the vehicle number like MH04AB1234.");
  });
  it("distance is a whole number of km from 1 to 4000", () => {
    for (const d of [0, 4001, 2.5, -3, "abc"]) expect(bad({ distanceKm: d })).toBe("Enter the distance in whole km, from 1 to 4000.");
    expect(ok({ distanceKm: 1 })).toEqual({ distanceKm: 1 });
    expect(ok({ distanceKm: "4000" })).toEqual({ distanceKm: 4000 });
  });
  it("the e-way bill number has 12 digits once spaces are gone", () => {
    expect(ok({ ewbNo: "1234 5678 9012" })).toEqual({ ewbNo: "123456789012" });
    for (const n of ["12345678901", "1234567890123", "12345678901a"]) expect(bad({ ewbNo: n })).toBe("The e-way bill number has 12 digits.");
  });
  it("the transporter is optional and at most 100 characters", () => {
    expect(ok({ transporter: "  Swift Freight  " })).toEqual({ transporter: "Swift Freight" });
    expect(ok({ transporter: "x".repeat(100) }).transporter).toHaveLength(100);
    expect(bad({ transporter: "x".repeat(101) })).toBe("Use 100 characters or fewer for the transporter.");
  });
  it("ewbMissing lists vehicle number, distance and e-way bill number in that order", () => {
    expect(ewbMissing({})).toEqual(["vehicle number", "distance", "e-way bill number"]);
    expect(ewbMissing({ vehicleNo: "MH04AB1234", distanceKm: 20, ewbNo: "123456789012" })).toEqual([]);
  });
});

describe("dispatchDocProblem", () => {
  const tr = { number: "TR-000005" };
  const gstins = docGstins(requested.find((t) => t.number === "TR-000005")!, GST_REGISTRATIONS);
  const docOf = (total: number, ewb: TransferDoc["ewb"] = {}) => ({ number: "ST27-000001", total, ewb });

  it("nothing is needed for a transfer inside one GSTIN", () => expect(dispatchDocProblem(tr, undefined, null, { total: 90000 })).toBeNull());
  it("the limit is ₹50,000.00: that needs no e-way bill, ₹50,000.01 does", () => {
    expect(TRANSFER_DOC_THRESHOLD).toBe(50000);
    expect(dispatchDocProblem(tr, undefined, gstins, { total: 50000 })).toBeNull();
    expect(dispatchDocProblem(tr, undefined, gstins, { total: 50000.01 })).toMatch(/^TR-000005 is worth ₹50,000\.01, over ₹50,000/);
    expect(dispatchDocProblem(tr, docOf(50000), gstins)).toBeNull();
    expect(dispatchDocProblem(tr, docOf(50000.01), gstins)).not.toBeNull();
  });
  it("₹58,800 with no document asks for the invoice and the e-way bill", () => {
    expect(dispatchDocProblem(tr, undefined, gstins, { total: 58800 })).toBe(
      "TR-000005 is worth ₹58,800, over ₹50,000, so it needs an e-way bill. Open its tax invoice, make it, and enter the e-way bill before dispatch.",
    );
  });
  it("lists what is still missing, in order, joined with commas and 'and'", () => {
    expect(dispatchDocProblem(tr, docOf(58800, { vehicleNo: "MH04AB1234" }), gstins)).toBe(
      "Enter the distance and e-way bill number on ST27-000001 before dispatch. It is over ₹50,000, so it needs an e-way bill.",
    );
    expect(dispatchDocProblem(tr, docOf(58800), gstins)).toBe("Enter the vehicle number, distance and e-way bill number on ST27-000001 before dispatch. It is over ₹50,000, so it needs an e-way bill.");
    expect(dispatchDocProblem(tr, docOf(58800, { vehicleNo: "MH04AB1234", distanceKm: 20 }), gstins)).toBe("Enter the e-way bill number on ST27-000001 before dispatch. It is over ₹50,000, so it needs an e-way bill.");
  });
  it("a complete document passes; a small one needs no fields", () => {
    expect(dispatchDocProblem(tr, docOf(58800, { vehicleNo: "MH04AB1234", distanceKm: 20, ewbNo: "123456789012" }), gstins)).toBeNull();
    expect(dispatchDocProblem(tr, docOf(23814), gstins)).toBeNull();
  });
  it("no document and no value to judge by gives null", () => expect(dispatchDocProblem(tr, undefined, gstins)).toBeNull());
});

describe("schema", () => {
  it("parses a built document with its id and timestamps", () => {
    const doc = { ...made(picked("TR-000005")), id: "std-1", createdAt: TODAY, updatedAt: TODAY };
    expect(TransferDocSchema.safeParse(doc).success).toBe(true);
  });
  it("refuses a number outside the ST series", () => {
    const doc = { ...made(picked("TR-000005")), id: "std-1", createdAt: TODAY, updatedAt: TODAY, number: "INV-1" };
    expect(TransferDocSchema.safeParse(doc).success).toBe(false);
  });
});
