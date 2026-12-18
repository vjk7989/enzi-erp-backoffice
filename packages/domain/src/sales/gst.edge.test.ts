// S3.1.3 edge cases: GST split of a tax-inclusive price, demo registrations.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GST_REGISTRATIONS, GstRegistrationSchema, STATE_ABBRS, STATE_CODES, registrationFor, splitGst } from "./gst";

const paise = (rupees: number) => Math.round(rupees * 100);

/** Independent reference: nearest paisa of paise * 100 / (100 + rate), half up. */
function refTaxable(p: number, rate: number): number {
  const num = p * 100;
  const d = 100 + rate;
  const q = Math.floor(num / d);
  return 2 * (num - q * d) >= d ? q + 1 : q;
}

/** Deterministic pseudo-random paise in [1, 9_999_999]. */
function samplePaise(n: number): number[] {
  let s = 20261211;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) % 2147483648;
    out.push(1 + (s % 9_999_999));
  }
  return out;
}

describe("splitGst price boundaries", () => {
  it("₹0 gives all zeros at 5% for apparel", () => {
    expect(splitGst(0, "6109", "MH", "MH")).toEqual({ rate: 5, taxable: 0, tax: 0, cgst: 0, sgst: 0, igst: 0 });
  });
  it("₹0.01 is all taxable value (0.0095 rounds to 0.01), no tax", () => {
    expect(splitGst(0.01, "6109", "MH", "MH")).toEqual({ rate: 5, taxable: 0.01, tax: 0, cgst: 0, sgst: 0, igst: 0 });
  });
  it("₹1 apparel: taxable 0.95, tax 0.05, odd paisa to SGST", () => {
    expect(splitGst(1, "6109", "MH", "MH")).toEqual({ rate: 5, taxable: 0.95, tax: 0.05, cgst: 0.02, sgst: 0.03, igst: 0 });
  });
  it("₹2,624.99 is 5%", () => {
    const s = splitGst(2624.99, "6109", "MH", "MH");
    expect(s.rate).toBe(5);
    expect(s.taxable).toBe(2499.99);
  });
  it("₹2,625.00 is 5% with taxable exactly 2,500.00", () => {
    expect(splitGst(2625, "6109", "MH", "MH")).toEqual({ rate: 5, taxable: 2500, tax: 125, cgst: 62.5, sgst: 62.5, igst: 0 });
  });
  it("₹2,625.01 is 18%", () => {
    const s = splitGst(2625.01, "6109", "MH", "MH");
    expect(s.rate).toBe(18);
    expect(paise(s.taxable)).toBe(refTaxable(262501, 18));
  });
  it("the 5%/18% switch also holds for HSN 62xx", () => {
    expect(splitGst(2625, "6205", "MH", "MH").rate).toBe(5);
    expect(splitGst(2625.01, "6205", "MH", "MH").rate).toBe(18);
  });
  it("₹99,999.99 is 18%: taxable 84,745.75, tax 15,254.24", () => {
    expect(splitGst(99999.99, "6109", "MH", "MH")).toEqual({
      rate: 18,
      taxable: 84745.75,
      tax: 15254.24,
      cgst: 7627.12,
      sgst: 7627.12,
      igst: 0,
    });
  });
});

describe("splitGst odd inputs (recorded behaviour)", () => {
  it("a price with 3 decimals is rounded to paise first (2624.994 -> 2624.99, 2625.005 -> 2625.01)", () => {
    expect(splitGst(2624.994, "6109", "MH", "MH")).toEqual(splitGst(2624.99, "6109", "MH", "MH"));
    expect(splitGst(2625.005, "6109", "MH", "MH")).toEqual(splitGst(2625.01, "6109", "MH", "MH"));
  });
  it("a negative price is refused, -0.01 included; 0 is still accepted", () => {
    expect(() => splitGst(-100, "6109", "MH", "MH")).toThrow();
    expect(() => splitGst(-0.01, "6109", "MH", "MH")).toThrow();
    expect(() => splitGst(0, "6109", "MH", "MH")).not.toThrow();
  });
  it("NaN and infinities are refused", () => {
    for (const p of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => splitGst(p, "6109", "MH", "MH"), String(p)).toThrow();
    }
  });
});

describe("splitGst HSN", () => {
  it.each([
    ["6109", 5],
    ["61091000", 5],
    ["62", 5],
    ["6", 18],
    ["", 18],
    ["4202", 18],
    ["6309", 18],
    ["06109", 18],
  ])("HSN %j at ₹999 is %i%%", (hsn, rate) => {
    expect(splitGst(999, hsn, "MH", "MH").rate).toBe(rate);
  });
  it("non-apparel stays 18% at ₹0.01 and at ₹99,999.99", () => {
    expect(splitGst(0.01, "4202", "MH", "MH").rate).toBe(18);
    expect(splitGst(99999.99, "4202", "MH", "MH").rate).toBe(18);
  });
});

describe("splitGst exactness over 1,000 sampled prices", () => {
  const sample = samplePaise(1000);

  it("taxable + CGST + SGST = price exactly, odd paisa to SGST, taxable is the nearest paisa", () => {
    for (const [i, p] of sample.entries()) {
      const hsn = i % 3 === 0 ? "4202" : i % 3 === 1 ? "6109" : "6205";
      const s = splitGst(p / 100, hsn, "MH", "MH");
      expect(paise(s.taxable) + paise(s.cgst) + paise(s.sgst), `price ${p}`).toBe(p);
      expect(paise(s.igst)).toBe(0);
      expect(paise(s.sgst) - paise(s.cgst), `price ${p}`).toBeGreaterThanOrEqual(0);
      expect(paise(s.sgst) - paise(s.cgst), `price ${p}`).toBeLessThanOrEqual(1);
      expect(paise(s.taxable), `price ${p}`).toBe(refTaxable(p, s.rate));
      // every amount is a whole number of paise
      for (const v of [s.taxable, s.tax, s.cgst, s.sgst]) expect(Math.abs(v * 100 - paise(v))).toBeLessThan(1e-6);
    }
  });

  it("taxable + IGST = price exactly across states, with no CGST/SGST", () => {
    for (const p of sample) {
      const s = splitGst(p / 100, "6109", "KA", "MH");
      expect(paise(s.taxable) + paise(s.igst), `price ${p}`).toBe(p);
      expect(paise(s.igst)).toBe(paise(s.tax));
      expect(s.cgst).toBe(0);
      expect(s.sgst).toBe(0);
    }
  });

  it("rate is 5% exactly when apparel taxable before tax <= ₹2,500", () => {
    for (const p of sample) {
      const s = splitGst(p / 100, "6109", "MH", "MH");
      expect(s.rate, `price ${p}`).toBe(p * 100 <= 250000 * 105 ? 5 : 18);
    }
  });
});

describe("splitGst odd paisa on both splits", () => {
  it("intra-state: odd tax paisa goes to SGST", () => {
    // ₹1: tax 5 paise -> 2 + 3
    const s = splitGst(1, "6109", "TG", "TG");
    expect([paise(s.cgst), paise(s.sgst), paise(s.igst)]).toEqual([2, 3, 0]);
  });
  it("intra-state: even tax splits equally", () => {
    const s = splitGst(2625, "6109", "DL", "DL");
    expect(s.cgst).toBe(s.sgst);
  });
  it("inter-state: the whole odd tax is IGST, nothing lost", () => {
    const s = splitGst(1, "6109", "DL", "MH");
    expect([paise(s.cgst), paise(s.sgst), paise(s.igst)]).toEqual([0, 0, 5]);
  });
});

describe("splitGst states", () => {
  it("every known state against itself is intra-state", () => {
    for (const st of STATE_ABBRS) expect(splitGst(2499, "6109", st, st).igst).toBe(0);
  });
  it("an unknown place-of-supply or registration state is refused", () => {
    for (const st of ["XX", "", "XY"]) {
      expect(() => splitGst(2499, "6109", st, "MH"), `pos ${st}`).toThrow();
      expect(() => splitGst(2499, "6109", "MH", st), `reg ${st}`).toThrow();
    }
  });
  it("codes are exact: lowercase or numeric state codes are unknown and refused", () => {
    for (const st of ["mh", "Mh", "27", " MH", "MH "]) {
      expect(() => splitGst(2499, "6109", st, "MH"), `pos ${JSON.stringify(st)}`).toThrow();
      expect(() => splitGst(2499, "6109", "MH", st), `reg ${JSON.stringify(st)}`).toThrow();
    }
  });
  it("every known pair of different states is IGST", () => {
    expect(splitGst(2499, "6109", "RJ", "TG")).toMatchObject({ cgst: 0, sgst: 0, igst: 119 });
  });
});

describe("STATE_CODES", () => {
  it("is the 36 current GST state codes, TG for Telangana", () => {
    const expected = {
      JK: "01", HP: "02", PB: "03", CH: "04", UK: "05", HR: "06", DL: "07", RJ: "08", UP: "09", BR: "10", SK: "11", AR: "12",
      NL: "13", MN: "14", MZ: "15", TR: "16", ML: "17", AS: "18", WB: "19", JH: "20", OD: "21", CG: "22", MP: "23", GJ: "24",
      DH: "26", MH: "27", KA: "29", GA: "30", LD: "31", KL: "32", TN: "33", PY: "34", AN: "35", TG: "36", AP: "37", LA: "38",
    };
    expect(STATE_CODES).toEqual(expected);
    expect(Object.entries(STATE_CODES)).toEqual(Object.entries(expected));
    expect(STATE_ABBRS).toEqual(Object.keys(expected));
    expect(STATE_ABBRS).toHaveLength(36);
    expect(STATE_ABBRS[0]).toBe("JK");
    expect(STATE_ABBRS[35]).toBe("LA");
    expect(STATE_CODES.TG).toBe("36");
  });
});

describe("registrations edges", () => {
  it("each stateCode matches STATE_CODES and the GSTIN prefix", () => {
    for (const r of GST_REGISTRATIONS) {
      expect(r.stateCode).toBe(STATE_CODES[r.state]);
      expect(r.gstin.slice(0, 2)).toBe(r.stateCode);
    }
  });
  it("GSTINs are unique, 15 characters, legal names say (demo)", () => {
    expect(new Set(GST_REGISTRATIONS.map((r) => r.gstin)).size).toBe(GST_REGISTRATIONS.length);
    for (const r of GST_REGISTRATIONS) {
      expect(r.gstin).toMatch(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/);
      expect(r.legalName).toContain("(demo)");
      expect(r.demo).toBe(true);
    }
  });
  it("a location belongs to exactly one registration", () => {
    const ids = GST_REGISTRATIONS.flatMap((r) => r.locationIds);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(["loc-bhiwandi", "loc-hq", "loc-store-bandra", "loc-store-indira", "loc-store-jubilee", "loc-store-khan"]);
  });
  it.each(["", "LOC-HQ", " loc-hq", "loc-hq ", "loc-store", "27"])("registrationFor(%j) throws", (id) => {
    expect(() => registrationFor(id)).toThrow();
  });
  it("GstRegistrationSchema refuses a bad GSTIN, an unknown state and demo=false", () => {
    const ok = GST_REGISTRATIONS[0];
    expect(GstRegistrationSchema.safeParse({ ...ok, gstin: "27AAEZD1234A1Z" }).success).toBe(false);
    expect(GstRegistrationSchema.safeParse({ ...ok, gstin: "27aaezd1234a1z5" }).success).toBe(false);
    expect(GstRegistrationSchema.safeParse({ ...ok, gstin: "27AAEZD1234A0Z5" }).success).toBe(false);
    expect(GstRegistrationSchema.safeParse({ ...ok, gstin: "27AAEZD1234A1X5" }).success).toBe(false);
    expect(GstRegistrationSchema.safeParse({ ...ok, state: "GJ" }).success).toBe(false);
    expect(GstRegistrationSchema.safeParse({ ...ok, demo: false }).success).toBe(false);
    expect(GstRegistrationSchema.safeParse({ ...ok, locationIds: [] }).success).toBe(false);
  });
  it("the seed JSON parses with the schema and equals the constant", () => {
    const seed = JSON.parse(readFileSync(new URL("../../../../apps/web/src/data/seed/selling/gst-registrations.json", import.meta.url), "utf8"));
    for (const r of seed) expect(GstRegistrationSchema.safeParse(r).success).toBe(true);
    expect(seed).toEqual(GST_REGISTRATIONS);
  });
});

describe("splitGst does not mutate inputs", () => {
  it("leaves the registration list untouched", () => {
    const before = JSON.stringify(GST_REGISTRATIONS);
    splitGst(2499, "6109", "KA", "MH");
    registrationFor("loc-hq");
    expect(JSON.stringify(GST_REGISTRATIONS)).toBe(before);
  });
});
