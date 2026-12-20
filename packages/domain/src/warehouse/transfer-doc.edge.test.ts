import { describe, expect, it } from "vitest";

import type { HsnCode } from "../product/hsn";
import { GST_REGISTRATIONS } from "../sales/gst";
import type { Transfer } from "../stock/transfer";
import hsnSeed from "../../../../apps/web/src/data/seed/stock/hsn-codes.json";
import styleSeed from "../../../../apps/web/src/data/seed/stock/styles.json";
import stockTransferSeed from "../../../../apps/web/src/data/seed/stock/transfers.json";
import requestedSeed from "../../../../apps/web/src/data/seed/warehouse/transfers-requested.json";
import {
  buildTransferDoc,
  dispatchDocProblem,
  docGstins,
  ewbMissing,
  ewbProblem,
  TransferDocSchema,
  transferDocNumber,
} from "./transfer-doc";

const TODAY = "2026-12-20";
const styles = styleSeed as never as { code: string; cost: number; hsn: string }[];
const hsn = hsnSeed as never as HsnCode[];
const requested = requestedSeed as never as Transfer[];
const allTransfers = [...(stockTransferSeed as never as Transfer[]), ...requested];
const byNumber = (n: string) => allTransfers.find((t) => t.number === n)!;

/** TR-000005 (Bhiwandi 27 → Khan 07) carrying the given lines, picked. */
const pickedWith = (lines: Transfer["lines"], over: Partial<Transfer> = {}): Transfer => ({ ...byNumber("TR-000005"), status: "picked", lines, ...over });
/** One picked piece-count of the fixture style `probe` at the given cost (HSN 6103: band 5% up to 2,500, 18% above). */
const probe = (cost: number, qty = 1, extra: Partial<{ hsn: HsnCode[] }> = {}) =>
  buildTransferDoc({
    transfer: pickedWith([{ skuId: "sku-probe-red-m", qty, pickedQty: qty }]),
    registrations: GST_REGISTRATIONS,
    styles: [{ code: "probe", cost, hsn: "6103" }],
    hsn: extra.hsn ?? hsn,
    today: TODAY,
    existingNumbers: [],
  });
const doc = (r: ReturnType<typeof buildTransferDoc>) => {
  if (!r.ok) throw new Error(r.error);
  return r.doc;
};
const err = (r: { ok: boolean; error?: string }) => (r.ok ? "no error" : r.error);
const gstins5 = docGstins(byNumber("TR-000005"), GST_REGISTRATIONS);

describe("R1 docGstins edges", () => {
  it("the worked R1 seeds: TR-000004 and TR-000008 null, TR-000003 to 36AAEZD1234A1Z8", () => {
    expect(docGstins(byNumber("TR-000004"), GST_REGISTRATIONS)).toBeNull();
    expect(docGstins(byNumber("TR-000008"), GST_REGISTRATIONS)).toBeNull();
    expect(docGstins(byNumber("TR-000003"), GST_REGISTRATIONS)?.to.gstin).toBe("36AAEZD1234A1Z8");
  });
  it("an unregistered from-site, both ends unregistered, and empty registrations give null", () => {
    expect(docGstins({ fromLocationId: "loc-kavya", toLocationId: "loc-store-indira" }, GST_REGISTRATIONS)).toBeNull();
    expect(docGstins({ fromLocationId: "loc-kavya", toLocationId: "loc-nowhere" }, GST_REGISTRATIONS)).toBeNull();
    expect(docGstins(byNumber("TR-000005"), [])).toBeNull();
  });
});

describe("R7 threshold built through paise", () => {
  // 42,372.88 at 18%: 4,237,288 + round(762,711.84) = 5,000,000 paise. One paisa more of cost tips it to 5,000,001.
  it("a built total of exactly 50,000.00 needs no e-way bill; 50,000.01 does", () => {
    const at = doc(probe(42372.88));
    expect([at.lines[0]!.gstPct, at.taxable, at.igst, at.total]).toEqual([18, 42372.88, 7627.12, 50000]);
    expect(dispatchDocProblem({ number: "TR-000005" }, undefined, gstins5, { total: at.total })).toBeNull();
    const over = doc(probe(42372.89));
    expect(over.total).toBe(50000.01);
    expect(dispatchDocProblem({ number: "TR-000005" }, undefined, gstins5, { total: over.total })).toBe(
      "TR-000005 is worth ₹50,000.01, over ₹50,000, so it needs an e-way bill. Open its tax invoice, make it, and enter the e-way bill before dispatch.",
    );
  });
});

describe("R3 paise rounding and the band", () => {
  it("a half paisa of IGST rounds up: 0.10 at 5% is 1 paisa, 0.30 at 5% is 2 paise", () => {
    const tenth = doc(probe(0.1));
    expect([tenth.taxable, tenth.igst, tenth.total]).toEqual([0.1, 0.01, 0.11]);
    const thirty = doc(probe(0.3));
    expect([thirty.taxable, thirty.igst, thirty.total]).toEqual([0.3, 0.02, 0.32]);
  });
  it("the document IGST is the sum of the rounded line IGSTs, and total = taxable + igst", () => {
    const r = buildTransferDoc({
      transfer: pickedWith([
        { skuId: "sku-probe-red-m", qty: 1, pickedQty: 1 },
        { skuId: "sku-probe-blue-l", qty: 1, pickedQty: 1 },
      ]),
      registrations: GST_REGISTRATIONS,
      styles: [{ code: "probe", cost: 0.1, hsn: "6103" }],
      hsn,
      today: TODAY,
      existingNumbers: [],
    });
    const d = doc(r);
    expect(d.lines.map((l) => l.igst)).toEqual([0.01, 0.01]);
    expect([d.taxable, d.igst, d.total]).toEqual([0.2, 0.02, 0.22]);
  });
  it("cost equal to upTo (2,500) gets the low rate; 2,500.01 gets the high rate", () => {
    expect(doc(probe(2500)).lines[0]).toMatchObject({ gstPct: 5, taxable: 2500, igst: 125 });
    expect(doc(probe(2500.01)).lines[0]).toMatchObject({ gstPct: 18, taxable: 2500.01, igst: 450 });
  });
});

describe("R3 rule on today", () => {
  const only = (rates: HsnCode["rates"]) => [{ ...hsn.find((h) => h.code === "6103")!, rates }];
  it("a rule that starts after today is not in force: the ruleOn sentence comes back as it is", () => {
    const r = probe(1000, 1, { hsn: only([{ from: "2026-12-21", rule: { kind: "flat", rate: 12 } }]) });
    expect(err(r)).toBe("HSN 6103 has no GST rate on 20 Dec 2026.");
  });
  it("a rule starting today applies; a later change does not", () => {
    const band = { kind: "band" as const, low: 5, high: 18, upTo: 2500 };
    expect(doc(probe(1000, 1, { hsn: only([{ from: "2017-07-01", rule: band }, { from: TODAY, rule: { kind: "flat", rate: 12 } }]) })).lines[0]!.gstPct).toBe(12);
    expect(doc(probe(1000, 1, { hsn: only([{ from: "2017-07-01", rule: band }, { from: "2026-12-21", rule: { kind: "flat", rate: 12 } }]) })).lines[0]!.gstPct).toBe(5);
  });
});

describe("R3 mixed lines and status", () => {
  it("an unpicked line is skipped before its style is looked up, so an unknown SKU there does no harm", () => {
    const t = pickedWith([
      { skuId: "sku-ghost-red-m", qty: 4, pickedQty: 0 },
      { skuId: "garbage", qty: 2 },
      { skuId: "sku-flex-jogger-charcoal-s", qty: 3, pickedQty: 2 },
    ]);
    const before = JSON.stringify(t);
    const d = doc(buildTransferDoc({ transfer: t, registrations: GST_REGISTRATIONS, styles, hsn, today: TODAY, existingNumbers: [] }));
    expect(d.lines.map((l) => [l.skuId, l.qty])).toEqual([["sku-flex-jogger-charcoal-s", 2]]);
    expect([d.taxable, d.igst, d.total]).toEqual([2240, 112, 2352]);
    expect(d.madeBy).toBe("");
    expect(JSON.stringify(t)).toBe(before);
  });
  it("a dispatched transfer is refused like a requested one", () => {
    const t = { ...byNumber("TR-000005"), status: "dispatched" } as Transfer;
    expect(err(buildTransferDoc({ transfer: t, registrations: GST_REGISTRATIONS, styles, hsn, today: TODAY, existingNumbers: [] }))).toBe(
      "Pick TR-000005 first. The tax invoice uses the picked pieces.",
    );
  });
});

describe("R4 number series", () => {
  it("runs past gaps and out-of-order numbers to the highest + 1", () => {
    expect(transferDocNumber("27", ["ST27-000007", "ST27-000002", "ST27-000004"])).toBe("ST27-000008");
  });
  it("ignores other GSTINs' series and malformed numbers", () => {
    expect(transferDocNumber("27", ["ST07-000050", "ST29-000040", "ST270-000099", "st27-000030", "ST27-", "ST27-12a", "ST27-000003", ""])).toBe("ST27-000004");
  });
  it("a document sent from Khan (07) takes the ST07 series, untouched by ST27 numbers", () => {
    const t = pickedWith([{ skuId: "sku-flex-jogger-charcoal-s", qty: 1, pickedQty: 1 }], { fromLocationId: "loc-store-khan", toLocationId: "loc-bhiwandi" });
    const d = doc(buildTransferDoc({ transfer: t, registrations: GST_REGISTRATIONS, styles, hsn, today: TODAY, existingNumbers: ["ST27-000005", "ST07-000001"] }));
    expect(d.number).toBe("ST07-000002");
    expect([d.from.stateCode, d.to.stateCode]).toEqual(["07", "27"]);
  });
});

describe("R6 ewbProblem boundaries", () => {
  const VEH = "Enter the vehicle number like MH04AB1234.";
  const KM = "Enter the distance in whole km, from 1 to 4000.";
  const EWB = "The e-way bill number has 12 digits.";
  const ok = (input: Parameters<typeof ewbProblem>[0]) => {
    const r = ewbProblem(input);
    if (!r.ok) throw new Error(r.error);
    return r.ewb;
  };
  it("vehicle shapes: 1-digit RTO, 0 to 3 series letters, lowercase with hyphens; 4 letters or 5 digits refused", () => {
    expect(ok({ vehicleNo: "MH4A1234" }).vehicleNo).toBe("MH4A1234");
    expect(ok({ vehicleNo: "MH041234" }).vehicleNo).toBe("MH041234");
    expect(ok({ vehicleNo: "MH04ABC1234" }).vehicleNo).toBe("MH04ABC1234");
    expect(ok({ vehicleNo: "dl-1c-aa-1111" }).vehicleNo).toBe("DL1CAA1111");
    expect(err(ewbProblem({ vehicleNo: "MH04ABCD1234" }))).toBe(VEH);
    expect(err(ewbProblem({ vehicleNo: "MH04AB12345" }))).toBe(VEH);
    expect(err(ewbProblem({ vehicleNo: "M04AB1234" }))).toBe(VEH);
  });
  it("distance: 1 and 4000 pass, '12' and ' 12 ' become 12; -1 and NaN are refused", () => {
    expect(ok({ distanceKm: 1 })).toEqual({ distanceKm: 1 });
    expect(ok({ distanceKm: 4000 })).toEqual({ distanceKm: 4000 });
    expect(ok({ distanceKm: "12" })).toEqual({ distanceKm: 12 });
    expect(ok({ distanceKm: " 12 " })).toEqual({ distanceKm: 12 });
    expect(err(ewbProblem({ distanceKm: -1 }))).toBe(KM);
    expect(err(ewbProblem({ distanceKm: Number.NaN }))).toBe(KM);
    expect(err(ewbProblem({ distanceKm: "4001" }))).toBe(KM);
  });
  it("e-way bill number: spaces dropped; 11 or 13 digits, letters or hyphens refused", () => {
    expect(ok({ ewbNo: " 1234 5678 9012 " })).toEqual({ ewbNo: "123456789012" });
    for (const n of ["1234 5678 901", "1234 5678 9012 3", "ABCDEFGHIJKL", "1234-5678-9012"]) expect(err(ewbProblem({ ewbNo: n }))).toBe(EWB);
  });
  it("transporter: exactly 100 after trimming passes, 101 is refused", () => {
    expect(ok({ transporter: `  ${"t".repeat(100)}  ` }).transporter).toBe("t".repeat(100));
    expect(err(ewbProblem({ transporter: "t".repeat(101) }))).toBe("Use 100 characters or fewer for the transporter.");
  });
  it("whitespace-only fields are empty and left out", () => {
    expect(ok({ vehicleNo: "\t - ", distanceKm: "   ", ewbNo: "\t", transporter: "   " })).toEqual({});
  });
});

describe("ewbMissing and the joins", () => {
  const msg = (list: string) => `Enter the ${list} on ST27-000001 before dispatch. It is over ₹50,000, so it needs an e-way bill.`;
  const at = (ewb: Parameters<typeof ewbMissing>[0]) => dispatchDocProblem({ number: "TR-000005" }, { number: "ST27-000001", total: 58800, ewb }, gstins5);
  it("keeps the fixed order whatever is filled", () => {
    expect(ewbMissing({ distanceKm: 20 })).toEqual(["vehicle number", "e-way bill number"]);
    expect(ewbMissing({ ewbNo: "123456789012" })).toEqual(["vehicle number", "distance"]);
    expect(ewbMissing({ vehicleNo: "MH04AB1234", ewbNo: "123456789012", transporter: "x" })).toEqual(["distance"]);
  });
  it("joins 1, 2 and 3 missing fields as 'a', 'a and b', 'a, b and c'", () => {
    expect(at({ vehicleNo: "MH04AB1234", ewbNo: "123456789012" })).toBe(msg("distance"));
    expect(at({ distanceKm: 20 })).toBe(msg("vehicle number and e-way bill number"));
    expect(at({ transporter: "Swift" })).toBe(msg("vehicle number, distance and e-way bill number"));
  });
});

describe("R7 dispatchDocProblem edges", () => {
  const tr = { number: "TR-000005" };
  it("a doc of 50,000 or less with empty e-way bill fields gives null", () => {
    expect(dispatchDocProblem(tr, { number: "ST27-000001", total: 50000, ewb: {} }, gstins5)).toBeNull();
    expect(dispatchDocProblem(tr, { number: "ST27-000001", total: 0.01, ewb: {} }, gstins5)).toBeNull();
  });
  it("a complete doc just over 50,000 gives null", () => {
    expect(dispatchDocProblem(tr, { number: "ST27-000001", total: 50000.01, ewb: { vehicleNo: "MH04AB1234", distanceKm: 1, ewbNo: "123456789012" } }, gstins5)).toBeNull();
  });
  it("an existing doc decides over a built total", () => {
    expect(dispatchDocProblem(tr, { number: "ST27-000001", total: 23814, ewb: {} }, gstins5, { total: 90000 })).toBeNull();
  });
  it("shows amounts with Indian grouping", () => {
    expect(dispatchDocProblem(tr, undefined, gstins5, { total: 100000.5 })).toMatch(/^TR-000005 is worth ₹1,00,000\.5, over ₹50,000,/);
  });
});

describe("schema refusals", () => {
  const good = () => ({ ...doc(probe(1000)), id: "std-1", createdAt: TODAY, updatedAt: TODAY });
  it("a valid fixture parses (control)", () => expect(TransferDocSchema.safeParse(good()).success).toBe(true));
  it("refuses a negative or zero qty, a missing gstin, no lines, and a fractional distance", () => {
    const g = good();
    expect(TransferDocSchema.safeParse({ ...g, lines: [{ ...g.lines[0]!, qty: -1 }] }).success).toBe(false);
    expect(TransferDocSchema.safeParse({ ...g, lines: [{ ...g.lines[0]!, qty: 0 }] }).success).toBe(false);
    const { gstin: _drop, ...noGstin } = g.from;
    expect(TransferDocSchema.safeParse({ ...g, from: noGstin }).success).toBe(false);
    expect(TransferDocSchema.safeParse({ ...g, to: { ...g.to, gstin: "" } }).success).toBe(false);
    expect(TransferDocSchema.safeParse({ ...g, lines: [] }).success).toBe(false);
    expect(TransferDocSchema.safeParse({ ...g, ewb: { distanceKm: 2.5 } }).success).toBe(false);
  });
});
