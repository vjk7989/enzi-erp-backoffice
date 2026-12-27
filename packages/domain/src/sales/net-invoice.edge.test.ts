// E25.3 edge cases: prices without GST (R4, R7), series B, and the share a credit note takes (R15). Amounts worked out by hand.
import { describe, expect, it } from "vitest";
import { rateForNet, type RateRule } from "../product/hsn";
import { registrationFor } from "./gst";
import { creditShare, netLine, nextNumber } from "./invoice";

type Share = { qty: number; taxable: number; cgst: number; sgst: number; igst: number };
const NONE: Share = { qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
const KEYS = ["taxable", "cgst", "sgst", "igst"] as const;
const paise = (n: number) => Math.round(n * 100);

/** Credits the pieces in this order; gives each note's amounts. */
function creditAll(line: Share, split: number[]) {
  let credited = NONE;
  return split.map((qty) => {
    const s = creditShare(line, credited, qty);
    const add = (k: (typeof KEYS)[number]) => (paise(credited[k]) + paise(s[k])) / 100;
    credited = { qty: credited.qty + qty, taxable: add("taxable"), cgst: add("cgst"), sgst: add("sgst"), igst: add("igst") };
    return s;
  });
}
const summed = (notes: ReturnType<typeof creditAll>, k: (typeof KEYS)[number] | "total") => notes.reduce((a, n) => a + paise(n[k]), 0) / 100;

describe("rateForNet", () => {
  const band: RateRule = { kind: "band", low: 5, high: 18, upTo: 2500 };
  it("the limit itself is the low rate, one paisa more is the high rate; the limit is not raised by the tax", () => {
    expect([2499.99, 2500, 2500.01, 2625].map((p) => rateForNet(band, p))).toEqual([5, 5, 18, 18]);
  });
  it("a flat rule ignores the price, and 0% stays 0", () => {
    expect(rateForNet({ kind: "flat", rate: 18 }, 0.01)).toBe(18);
    expect(rateForNet({ kind: "flat", rate: 0 }, 99999)).toBe(0);
  });
});

describe("netLine", () => {
  it("gives the worked examples", () => {
    expect(netLine(800, 100, 5, false)).toEqual({ taxable: 80000, cgst: 2000, sgst: 2000, igst: 0, total: 84000 });
    expect(netLine(800, 100, 5, true)).toEqual({ taxable: 80000, cgst: 0, sgst: 0, igst: 4000, total: 84000 });
    expect(netLine(333.33, 3, 5, false)).toEqual({ taxable: 999.99, cgst: 25, sgst: 25, igst: 0, total: 1049.99 });
  });
  it("exactly half a paisa of tax goes up, just under goes down, and CGST is the lower half", () => {
    expect(netLine(0.1, 1, 5, false)).toEqual({ taxable: 0.1, cgst: 0, sgst: 0.01, igst: 0, total: 0.11 }); // 0.5 paisa
    expect(netLine(0.09, 1, 5, false)).toEqual({ taxable: 0.09, cgst: 0, sgst: 0, igst: 0, total: 0.09 }); // 0.45 paisa
    expect(netLine(0.25, 1, 18, false)).toEqual({ taxable: 0.25, cgst: 0.02, sgst: 0.03, igst: 0, total: 0.3 }); // 4.5 paise
    expect(netLine(0.25, 1, 18, true)).toEqual({ taxable: 0.25, cgst: 0, sgst: 0, igst: 0.05, total: 0.3 });
  });
  it("the tax is rounded on the line, not on each piece", () => {
    expect(netLine(0.1, 10, 5, true).igst).toBe(0.05); // per piece it would be 0.10
  });
  it("a price that floats badly, a 0% line and a very large line stay exact", () => {
    expect(netLine(1.15, 3, 5, false)).toEqual({ taxable: 3.45, cgst: 0.08, sgst: 0.09, igst: 0, total: 3.62 });
    expect(netLine(800, 2, 0, false)).toEqual({ taxable: 1600, cgst: 0, sgst: 0, igst: 0, total: 1600 });
    expect(netLine(99999.99, 9999, 40, false)).toEqual({ taxable: 999899900.01, cgst: 199979980, sgst: 199979980, igst: 0, total: 1399859860.01 });
  });
});

describe("creditShare", () => {
  const line = (price: number, qty: number, rate: number, inter = false): Share => ({ qty, ...netLine(price, qty, rate, inter) });

  it("10 of 100 pieces at 800 take 8,000 + 200 + 200 = 8,400", () => {
    expect(creditShare(line(800, 100, 5), NONE, 10)).toEqual({ taxable: 8000, cgst: 200, sgst: 200, igst: 0, total: 8400 });
  });
  it("3 x 333.33 back one by one: the odd paisa goes to SGST when level, then to the half with more left", () => {
    expect(creditAll(line(333.33, 3, 5), [1, 1, 1])).toEqual([
      { taxable: 333.33, cgst: 8.33, sgst: 8.34, igst: 0, total: 350 },
      { taxable: 333.33, cgst: 8.34, sgst: 8.33, igst: 0, total: 350 },
      { taxable: 333.33, cgst: 8.33, sgst: 8.33, igst: 0, total: 349.99 },
    ]);
  });
  it("the whole line back at once is the invoice line itself, odd paisa included", () => {
    expect(creditShare(line(0.25, 1, 18), NONE, 1)).toEqual({ taxable: 0.25, cgst: 0.02, sgst: 0.03, igst: 0, total: 0.3 });
  });
  it("7 x 0.30 back one by one: rounding up early never takes more tax than the line has", () => {
    const notes = creditAll(line(0.3, 7, 5), [1, 1, 1, 1, 1, 1, 1]); // 10.5, so 11 paise of tax; 11 / 7 rounds to 2
    expect(notes.map((n) => paise(n.cgst) + paise(n.sgst))).toEqual([2, 2, 2, 2, 2, 1, 0]);
  });
  it.each([
    ["7 x 0.30 at 5%", 0.3, 5],
    ["7 x 333.33 at 5%", 333.33, 5],
    ["7 x 2500.01 at 18%", 2500.01, 18],
    ["7 x 0.01 at 40%", 0.01, 40],
  ])("%s: every way of returning it adds up to the line, and no note is negative", (_name, price, rate) => {
    for (const inter of [false, true]) {
      const whole = netLine(price, 7, rate, inter);
      for (const split of [[7], [1, 1, 1, 1, 1, 1, 1], [3, 4], [6, 1], [1, 6], [2, 2, 3], [5, 1, 1]]) {
        const notes = creditAll({ qty: 7, ...whole }, split);
        for (const k of [...KEYS, "total"] as const) {
          expect(summed(notes, k), `${k} of ${split} inter ${inter}`).toBe(whole[k]);
          expect(Math.min(...notes.map((n) => n[k]))).toBeGreaterThanOrEqual(0);
        }
        for (const n of notes) expect(paise(n.total)).toBe(KEYS.reduce((a, k) => a + paise(n[k]), 0));
      }
    }
  });
});

describe("series B", () => {
  const B = { gstin: registrationFor("loc-bhiwandi").gstin, fy: "2627", series: "B" } as const;
  it("has 6 digits, runs to 999999 and is then full", () => {
    expect(nextNumber(B, [])).toBe("MH-B-2627-000001");
    expect(nextNumber(B, ["MH-B-2627-999998"])).toBe("MH-B-2627-999999");
    expect(() => nextNumber(B, ["MH-B-2627-999999"])).toThrow(/full/);
  });
  it("does not count W, Bandra (BD) or another year, and they do not count B", () => {
    const existing = ["MH-W-2627-000500", "MH-BD-2627-00099", "MH-B-2526-000040", "MH-B-2627-000007"];
    expect(nextNumber(B, existing)).toBe("MH-B-2627-000008");
    expect(nextNumber({ ...B, series: "BD" }, existing)).toBe("MH-BD-2627-00100");
    expect(nextNumber({ ...B, fy: "2728" }, existing)).toBe("MH-B-2728-000001");
  });
});
