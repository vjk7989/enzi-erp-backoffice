// E3.1 edge cases: GSTIN check character, gstinProblem order, R4-R7, registrations from a list, schema refine.
import { describe, expect, it } from "vitest";
import { STARTER_CHART } from "../finance/books";
import { GST_ACCOUNTS } from "../finance/gst-accounts";
import {
  GST_REGISTRATIONS, GSTIN_FORMAT, GstRegistrationSchema, GstinRecordSchema, STATE_ABBRS, STATE_CODES, STATE_NAMES,
  gstinCheckChar, gstinProblem, isValidGstin, registrationFor, registrationsFrom, siteGstProblem, type StateAbbr,
} from "./gst";
import { nextNumber } from "./invoice";

const CS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Independent reference of the GSTN algorithm, written from §2.1 R3. */
function refCheck(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = CS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CS[(36 - (sum % 36)) % 36];
}

/** Deterministic LCG. */
function rng(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s % n;
  };
}
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DIGITS = "0123456789";
const CODES = Object.values(STATE_CODES);

/** A random first 14 characters in the GSTIN shape with a known state code. */
function randomFirst14(r: (n: number) => number): string {
  const pick = (set: string) => set[r(set.length)];
  let s = CODES[r(CODES.length)];
  for (let i = 0; i < 5; i++) s += pick(LETTERS);
  for (let i = 0; i < 4; i++) s += pick(DIGITS);
  s += pick(LETTERS);
  s += pick("123456789" + LETTERS);
  return s + "Z";
}

const rec = (gstin: string, state: StateAbbr, demo?: boolean) => ({
  gstin, state, stateCode: gstin.slice(0, 2), legalName: "ENZI India", address: "Mumbai", ...(demo === undefined ? {} : { demo }),
});
const MH_DEMO = "27AAEZD1234A1Z5";
const ctx = (over = {}) => ({ records: [rec(MH_DEMO, "MH", true)], issued: false, companyName: "ENZI India", ...over });
const next = (gstin: string, legalName = "ENZI India", address = "Mumbai") => ({ gstin, legalName, address });

describe("gstinCheckChar vs an independent reference", () => {
  it("agrees on 2,000 random valid shapes, and only the reference char validates", () => {
    const r = rng(20261218);
    for (let n = 0; n < 2000; n++) {
      const f = randomFirst14(r);
      const c = refCheck(f);
      expect(gstinCheckChar(f), f).toBe(c);
      expect(isValidGstin(f + c), f + c).toBe(true);
    }
  });
  it("every other last character is refused (exhaustive for 200 shapes)", () => {
    const r = rng(7);
    for (let n = 0; n < 200; n++) {
      const f = randomFirst14(r);
      const good = refCheck(f);
      for (const c of CS) expect(isValidGstin(f + c)).toBe(c === good);
    }
  });
  it("boundary characters 0, 9, A, Z (14 of each)", () => {
    expect(gstinCheckChar("0".repeat(14))).toBe("0");
    expect(gstinCheckChar("9".repeat(14))).toBe("R");
    expect(gstinCheckChar("A".repeat(14))).toBe("6");
    expect(gstinCheckChar("Z".repeat(14))).toBe("E");
    for (const s of ["0".repeat(14), "9".repeat(14), "A".repeat(14), "Z".repeat(14)]) expect(gstinCheckChar(s)).toBe(refCheck(s));
  });
  it("each single char 0..Z at each position agrees with the reference", () => {
    for (let i = 0; i < 14; i++) {
      for (const c of CS) {
        const s = "0".repeat(i) + c + "0".repeat(13 - i);
        expect(gstinCheckChar(s), s).toBe(refCheck(s));
      }
    }
  });
  it("odd-position Z (p=70) folds to 1+34; worked example sums", () => {
    expect(gstinCheckChar("0Z000000000000")).toBe(refCheck("0Z000000000000"));
    expect(gstinCheckChar("0Z000000000000")).toBe("1"); // term 35, (36-35)=1
    expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V");
    expect(gstinCheckChar("24AAEZD1234A1Z")).toBe("8");
    expect(gstinCheckChar("27AAEZD1234B1Z")).toBe("0");
  });
  it("isValidGstin needs the shape too, even with the right check char", () => {
    expect(isValidGstin("27AAPFU0939F1ZV")).toBe(true);
    expect(isValidGstin("27aapfu0939f1zv")).toBe(false);
    expect(isValidGstin(" 27AAPFU0939F1ZV")).toBe(false);
    expect(isValidGstin("27AAPFU0939F1ZV ")).toBe(false);
    expect(isValidGstin("27AAPFU0939F1YV")).toBe(false); // 14th must be Z
    expect(isValidGstin("27AAPFU0939F0Z" + refCheck("27AAPFU0939F0Z"))).toBe(false); // entity 0 refused
    expect(isValidGstin("")).toBe(false);
    expect(isValidGstin("27AAPFU0939F1ZV0")).toBe(false);
  });
});

describe("gstinProblem normalisation", () => {
  it("lowercase with surrounding spaces, tabs and newlines is accepted", () => {
    expect(gstinProblem(next("  24aaezd1234a1z8  "), ctx())).toBeNull();
    expect(gstinProblem(next("\t24AAEZD1234a1Z8\n"), ctx())).toBeNull();
  });
  it("inner spaces are refused as a bad shape", () => {
    expect(gstinProblem(next("24AAEZD 1234A1Z8"), ctx())).toBe("Enter a 15-character GSTIN, like 27AAPFU0939F1ZV.");
    expect(gstinProblem(next("24 AAEZD1234A1Z8"), ctx())).toBe("Enter a 15-character GSTIN, like 27AAPFU0939F1ZV.");
  });
  it("the suggested check char is upper case after lowercase input", () => {
    expect(gstinProblem(next("32aaezd1234a1z0"), ctx())).toBe("This GSTIN's last character is wrong. It should be B.");
  });
  it("an edit that only changes case or spaces is not a number change", () => {
    const before = { gstin: MH_DEMO, demo: true };
    expect(gstinProblem(next(" 27aaezd1234a1z5 "), ctx({ before, issued: true }))).toBeNull();
  });
  it("14 and 16 characters are bad shape", () => {
    expect(gstinProblem(next("24AAEZD1234A1Z"), ctx())).toBe("Enter a 15-character GSTIN, like 27AAPFU0939F1ZV.");
    expect(gstinProblem(next("24AAEZD1234A1Z88"), ctx())).toBe("Enter a 15-character GSTIN, like 27AAPFU0939F1ZV.");
  });
});

describe("gstinProblem order: R1 empty, R5 in use, R1 shape, R2, R5 move, R3, R4, legal name, address", () => {
  const before = { gstin: MH_DEMO, demo: true };
  it("empty beats everything, even issued with blank names", () => {
    expect(gstinProblem(next("   ", "", ""), ctx({ before, issued: true }))).toBe("Enter the GSTIN.");
  });
  it("R5 in use beats a bad shape", () => {
    expect(gstinProblem(next("BAD", "", ""), ctx({ before, issued: true }))).toBe(`Tax invoices already carry ${MH_DEMO}, so its number cannot change.`);
  });
  it("R5 in use beats a state move", () => {
    expect(gstinProblem(next("24AAEZD1234A1Z8"), ctx({ before, issued: true }))).toBe(`Tax invoices already carry ${MH_DEMO}, so its number cannot change.`);
  });
  it("shape beats blank names (add)", () => {
    expect(gstinProblem(next("ABC", "", ""), ctx())).toBe("Enter a 15-character GSTIN, like 27AAPFU0939F1ZV.");
  });
  it("R2 beats the state move and R3", () => {
    expect(gstinProblem(next("25AAEZD1234A1Z0"), ctx({ before }))).toBe("25 is not a GST state code in use.");
    for (const c of ["00", "25", "28", "39", "97", "99", "40"]) {
      expect(gstinProblem(next(`${c}AAEZD1234A1Z0`, "", ""), ctx())).toBe(`${c} is not a GST state code in use.`);
    }
  });
  it("state move beats R3 and names", () => {
    expect(gstinProblem(next("24AAEZD1234A1Z0", "", ""), ctx({ before }))).toBe("A GSTIN cannot move to another state. Add a new GSTIN for Gujarat instead.");
  });
  it("R3 beats R4 and names", () => {
    expect(gstinProblem(next("27AAEZD1234B1Z1", "", ""), ctx())).toBe("This GSTIN's last character is wrong. It should be 0.");
  });
  it("R4 beats names", () => {
    expect(gstinProblem(next("27AAEZD1234B1Z0", "", ""), ctx())).toBe(`ENZI India already has a GSTIN for Maharashtra (${MH_DEMO}).`);
  });
  it("legal name beats address", () => {
    expect(gstinProblem(next("24AAEZD1234A1Z8", "", ""), ctx())).toBe("Enter the legal name.");
    expect(gstinProblem(next("24AAEZD1234A1Z8", "x", "\t "), ctx())).toBe("Enter the registered address.");
  });
});

describe("R4 one GSTIN per state, PAN may repeat", () => {
  it("the same PAN in other states is fine", () => {
    for (const g of ["24AAEZD1234A1Z8", "33AAEZD1234A1Z9", "32AAEZD1234A1ZB"]) expect(gstinProblem(next(g), ctx())).toBeNull();
  });
  it("same GSTIN twice is refused by R4 (valid number)", () => {
    const records = [rec("24AAEZD1234A1Z8", "GJ")];
    expect(gstinProblem(next("24AAEZD1234A1Z8"), ctx({ records }))).toBe("ENZI India already has a GSTIN for Gujarat (24AAEZD1234A1Z8).");
  });
  it("uses the company name and the state name of the existing record", () => {
    const records = GST_REGISTRATIONS.map((r) => ({ gstin: r.gstin, state: r.state }));
    const tg = refCheck("36AAPFU0939F1Z");
    expect(gstinProblem(next(`36AAPFU0939F1Z${tg}`), ctx({ records, companyName: "Acme" }))).toBe("Acme already has a GSTIN for Telangana (36AAEZD1234A1Z8).");
  });
  it("editing a record does not clash with itself, but does with another state's record", () => {
    const records = [rec("24AAEZD1234A1Z8", "GJ"), rec(MH_DEMO, "MH", true)];
    expect(gstinProblem(next("24AAEZD1234A1Z8", "New name"), ctx({ records, before: { gstin: "24AAEZD1234A1Z8" } }))).toBeNull();
  });
  it("empty records: any valid GSTIN is fine", () => {
    expect(gstinProblem(next("27AAEZD1234B1Z0"), ctx({ records: [] }))).toBeNull();
  });
});

describe("R5 editing", () => {
  const before = { gstin: MH_DEMO, demo: true };
  it("issued: unchanged number with new names is fine, any change refused", () => {
    expect(gstinProblem(next(MH_DEMO, "New legal", "New addr"), ctx({ before, issued: true }))).toBeNull();
    expect(gstinProblem(next("27AAEZD1234B1Z0"), ctx({ before, issued: true }))).toBe(`Tax invoices already carry ${MH_DEMO}, so its number cannot change.`);
  });
  it("not issued: a valid same-state change is fine", () => {
    expect(gstinProblem(next("27AAEZD1234B1Z0"), ctx({ before }))).toBeNull();
  });
  it("state move names the new state", () => {
    expect(gstinProblem(next("32AAEZD1234A1ZB"), ctx({ before }))).toBe("A GSTIN cannot move to another state. Add a new GSTIN for Kerala instead.");
  });
  it("blank legal name or address while editing", () => {
    expect(gstinProblem(next(MH_DEMO, " ", "x"), ctx({ before }))).toBe("Enter the legal name.");
    expect(gstinProblem(next(MH_DEMO, "x", ""), ctx({ before }))).toBe("Enter the registered address.");
  });
  it("demo unchanged is exempt from R3; changing the number drops the exemption", () => {
    expect(gstinProblem(next(MH_DEMO), ctx({ before }))).toBeNull();
    // changed to another wrong check char: R3 applies again
    expect(gstinProblem(next("27AAEZD1234A1Z6"), ctx({ before }))).toBe("This GSTIN's last character is wrong. It should be 2.");
    // changed to the correct one: fine
    expect(gstinProblem(next("27AAEZD1234A1Z2"), ctx({ before }))).toBeNull();
  });
  it("a non-demo record with a wrong number is not exempt even unchanged", () => {
    expect(gstinProblem(next(MH_DEMO), ctx({ before: { gstin: MH_DEMO } }))).toBe("This GSTIN's last character is wrong. It should be 2.");
    expect(gstinProblem(next(MH_DEMO), ctx({ before: { gstin: MH_DEMO, demo: false } }))).toBe("This GSTIN's last character is wrong. It should be 2.");
  });
  it("adding (no before) never gets the exemption", () => {
    expect(gstinProblem(next(MH_DEMO), ctx({ records: [] }))).toBe("This GSTIN's last character is wrong. It should be 2.");
  });
  it("issued with no before (add) is ignored", () => {
    expect(gstinProblem(next("24AAEZD1234A1Z8"), ctx({ issued: true }))).toBeNull();
  });
});

describe("registrationsFrom", () => {
  const locs = [
    { id: "a-store", kind: "store", country: "India", state: "MH" },
    { id: "b-mill", kind: "mill", country: "India", state: "MH" },
    { id: "c-factory", kind: "factory", country: "India", state: "MH" },
    { id: "d-sg", kind: "store", country: "Singapore", state: "MH" },
    { id: "e-office", kind: "office", country: "India", state: "MH" },
    { id: "f-unknown", kind: "store", country: "India", state: "XX" },
    { id: "g-nostate", kind: "warehouse", country: "India" },
    { id: "h-wh", kind: "warehouse", country: "India", state: "MH" },
    { id: "i-dl", kind: "store", country: "India", state: "DL" },
  ];
  it("only India store/warehouse/office in the record's state, locations order", () => {
    const [mh, dl] = registrationsFrom([rec(MH_DEMO, "MH", true), rec("07AAEZD1234A1Z6", "DL", true)], locs);
    expect(mh.locationIds).toEqual(["a-store", "e-office", "h-wh"]);
    expect(dl.locationIds).toEqual(["i-dl"]);
  });
  it("an unknown or missing site state matches no record", () => {
    const out = registrationsFrom([rec(MH_DEMO, "MH", true)], locs);
    expect(out[0].locationIds).not.toContain("f-unknown");
    expect(out[0].locationIds).not.toContain("g-nostate");
  });
  it("empty lists", () => {
    expect(registrationsFrom([], locs)).toEqual([]);
    expect(registrationsFrom([rec(MH_DEMO, "MH", true)], [])[0].locationIds).toEqual([]);
  });
  it("keeps record order, copies fields, keeps demo:false, omits absent demo, no id/timestamps", () => {
    const stored = [
      { ...rec("24AAEZD1234A1Z8", "GJ", false), id: "g1", createdAt: "t", updatedAt: "t" },
      { ...rec(MH_DEMO, "MH"), id: "g2", createdAt: "t", updatedAt: "t" },
    ];
    const out = registrationsFrom(stored, locs);
    expect(out.map((r) => r.gstin)).toEqual(["24AAEZD1234A1Z8", MH_DEMO]);
    expect(out[0]).toEqual({ gstin: "24AAEZD1234A1Z8", state: "GJ", stateCode: "24", legalName: "ENZI India", address: "Mumbai", locationIds: [], demo: false });
    expect("demo" in out[1]).toBe(false);
    expect("id" in out[1]).toBe(false);
  });
  it("R6 worked: the demo sites rebuild today's locationIds", () => {
    const sites = [
      { id: "loc-hq", kind: "office", country: "India", state: "MH" },
      { id: "loc-bhiwandi", kind: "warehouse", country: "India", state: "MH" },
      { id: "loc-store-bandra", kind: "store", country: "India", state: "MH" },
      { id: "loc-store-khan", kind: "store", country: "India", state: "DL" },
      { id: "loc-store-indira", kind: "store", country: "India", state: "KA" },
      { id: "loc-store-jubilee", kind: "store", country: "India", state: "TG" },
      { id: "loc-sg", kind: "store", country: "Singapore" },
    ];
    const out = registrationsFrom(GST_REGISTRATIONS, sites);
    out.forEach((r, i) => expect([...r.locationIds].sort()).toEqual([...GST_REGISTRATIONS[i].locationIds].sort()));
  });
});

describe("registrationFor and nextNumber with a custom list", () => {
  const gj = { ...GST_REGISTRATIONS[0], gstin: "24AAEZD1234A1Z8", state: "GJ" as const, stateCode: "24", locationIds: ["loc-x"] };
  it("registrationFor uses the given list, not the default, and keeps the message", () => {
    expect(registrationFor("loc-x", [gj])).toBe(gj);
    expect(() => registrationFor("loc-hq", [gj])).toThrow("No GST registration for location loc-hq");
    expect(() => registrationFor("loc-x", [])).toThrow("No GST registration for location loc-x");
    expect(registrationFor("loc-hq").gstin).toBe(MH_DEMO);
  });
  it("nextNumber uses the given list; the default GSTIN is unknown in a custom list", () => {
    expect(nextNumber({ gstin: gj.gstin, fy: "2627", series: "W" }, ["GJ-W-2627-000004"], [gj])).toBe("GJ-W-2627-000005");
    expect(() => nextNumber({ gstin: MH_DEMO, fy: "2627", series: "W" }, [], [gj])).toThrow(`Unknown GSTIN ${MH_DEMO}`);
    expect(() => nextNumber({ gstin: gj.gstin, fy: "2627", series: "W" }, [])).toThrow("Unknown GSTIN 24AAEZD1234A1Z8");
    expect(() => nextNumber({ gstin: MH_DEMO, fy: "2627", series: "W" }, [], [])).toThrow();
  });
});

describe("siteGstProblem", () => {
  const regs = [{ state: "MH" as const }];
  const site = { kind: "store", country: "India", state: "MH", pin: "400050" };
  const PIN = { field: "pin", message: "Enter the 6-digit PIN code, like 400050." };
  it("PIN boundaries", () => {
    expect(siteGstProblem({ ...site, pin: "100000" }, regs, "ENZI India")).toBeNull();
    expect(siteGstProblem({ ...site, pin: "999999" }, regs, "ENZI India")).toBeNull();
    for (const pin of ["099999", "000000", "40005", "4000501", "", " 400050", "400050 ", "40O050", undefined]) {
      expect(siteGstProblem({ ...site, pin }, regs, "ENZI India"), String(pin)).toEqual(PIN);
    }
  });
  it("order: state, then PIN, then no GSTIN for the state", () => {
    expect(siteGstProblem({ ...site, state: undefined, pin: "1" }, regs, "ENZI India")).toEqual({ field: "state", message: "Choose the state this site is in." });
    expect(siteGstProblem({ ...site, state: "", pin: "1" }, regs, "ENZI India")?.message).toBe("Choose the state this site is in.");
    expect(siteGstProblem({ ...site, state: "KL", pin: "1" }, regs, "ENZI India")).toEqual(PIN);
    expect(siteGstProblem({ ...site, state: "KL" }, regs, "Acme")).toEqual({ field: "state", message: "Acme has no GSTIN for Kerala. Add one in Settings, GSTINs first." });
  });
  it("warehouse and office are checked like stores", () => {
    for (const kind of ["warehouse", "office"]) expect(siteGstProblem({ ...site, kind, pin: undefined }, regs, "ENZI India")).toEqual(PIN);
  });
  it("mills, factories and sites outside India are never checked", () => {
    for (const s of [
      { kind: "mill", country: "India" }, { kind: "factory", country: "India", pin: "1" },
      { kind: "store", country: "Singapore" }, { kind: "warehouse", country: "Singapore", state: "KL" },
    ]) expect(siteGstProblem(s, [], "ENZI India")).toBeNull();
  });
  it("no registrations at all: every India site's state has no GSTIN", () => {
    expect(siteGstProblem(site, [], "ENZI India")?.message).toBe("ENZI India has no GSTIN for Maharashtra. Add one in Settings, GSTINs first.");
  });
});

describe("GST_ACCOUNTS (R8)", () => {
  it("is the exact R8 table, codes unique and in STARTER_CHART", () => {
    expect(GST_ACCOUNTS.map((a) => [a.key, a.label, a.code])).toEqual([
      ["outputCgst", "CGST on sales", "2200"],
      ["outputSgst", "SGST on sales", "2210"],
      ["outputIgst", "IGST on sales", "2220"],
      ["input", "GST paid on buys", "1400"],
      ["importIgst", "IGST paid on imports", "1410"],
    ]);
    expect(new Set(GST_ACCOUNTS.map((a) => a.code)).size).toBe(5);
    for (const a of GST_ACCOUNTS) expect(STARTER_CHART.filter((c) => c.code === a.code), a.code).toHaveLength(1);
  });
});

describe("schema refine", () => {
  const base = { gstin: MH_DEMO, state: "MH" as const, stateCode: "27", legalName: "L", address: "A", locationIds: ["loc-hq"] };
  const recBase = { gstin: MH_DEMO, state: "MH" as const, stateCode: "27", legalName: "L", address: "A", id: "g", createdAt: "t", updatedAt: "t" };
  it("demo:true with a bad check char is accepted", () => {
    expect(GstRegistrationSchema.safeParse({ ...base, demo: true }).success).toBe(true);
    expect(GstinRecordSchema.safeParse({ ...recBase, demo: true }).success).toBe(true);
  });
  it("demo absent or false with a bad check char is refused on gstin", () => {
    for (const s of [GstRegistrationSchema, GstinRecordSchema]) {
      const obj = s === GstRegistrationSchema ? base : recBase;
      for (const d of [{}, { demo: false }]) {
        const r = s.safeParse({ ...obj, ...d });
        expect(r.success).toBe(false);
        if (!r.success) expect(r.error.issues.map((i) => i.path.join("."))).toEqual(["gstin"]);
      }
    }
  });
  it("demo absent with a valid number is accepted", () => {
    expect(GstRegistrationSchema.safeParse({ ...base, gstin: "27AAEZD1234B1Z0" }).success).toBe(true);
    expect(GstinRecordSchema.safeParse({ ...recBase, gstin: "27AAEZD1234B1Z0" }).success).toBe(true);
  });
  it("stateCode not matching the prefix or the state is refused, even for demo", () => {
    const bad = [
      { ...base, demo: true, stateCode: "24" },                       // code ≠ state, ≠ prefix
      { ...base, demo: true, state: "GJ" as const, stateCode: "24" }, // code = state but ≠ prefix
      { ...base, demo: true, state: "GJ" as const },                  // code = prefix but ≠ state
    ];
    for (const b of bad) {
      const r = GstRegistrationSchema.safeParse(b);
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues.map((i) => i.path.join("."))).toContain("stateCode");
    }
    expect(GstinRecordSchema.safeParse({ ...recBase, demo: true, stateCode: "24" }).success).toBe(false);
  });
  it("a lowercase GSTIN fails the regex; a state outside the table fails the enum", () => {
    expect(GstRegistrationSchema.safeParse({ ...base, demo: true, gstin: MH_DEMO.toLowerCase() }).success).toBe(false);
    expect(GstRegistrationSchema.safeParse({ ...base, demo: true, state: "XY" }).success).toBe(false);
  });
  it("registration still needs at least one site; a record carries none", () => {
    expect(GstRegistrationSchema.safeParse({ ...base, demo: true, locationIds: [] }).success).toBe(false);
    expect(GstinRecordSchema.safeParse({ ...recBase, demo: true }).data).not.toHaveProperty("locationIds");
  });
});

describe("state table consistency", () => {
  it("names exist for every abbr, codes are unique 2-digit, 25/28/97/99 absent", () => {
    expect(Object.keys(STATE_NAMES)).toEqual(STATE_ABBRS);
    expect(new Set(CODES).size).toBe(36);
    for (const c of CODES) expect(c).toMatch(/^\d{2}$/);
    for (const c of ["25", "28", "97", "99", "00", "39"]) expect(CODES).not.toContain(c);
    expect(GSTIN_FORMAT.source).toBe("^\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$");
  });
  it("each state code gives a GSTIN gstinProblem accepts on an empty register", () => {
    for (const a of STATE_ABBRS) {
      const f = `${STATE_CODES[a]}AAEZD1234A1Z`;
      expect(gstinProblem(next(f + refCheck(f)), ctx({ records: [] })), a).toBeNull();
    }
  });
});
