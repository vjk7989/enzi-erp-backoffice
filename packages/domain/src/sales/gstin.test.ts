import { describe, expect, it } from "vitest";
import { STARTER_CHART } from "../finance/books";
import { GST_ACCOUNTS } from "../finance/gst-accounts";
import gstSeed from "../../../../apps/web/src/data/seed/selling/gst-registrations.json";
import {
  GST_REGISTRATIONS, GstRegistrationSchema, GstinRecordSchema, STATE_ABBRS, STATE_CODES, STATE_NAMES,
  gstinCheckChar, gstinProblem, isValidGstin, registrationFor, registrationsFrom, siteGstProblem,
} from "./gst";
import { nextNumber } from "./invoice";

const MH = GST_REGISTRATIONS[0];
const rec = (gstin: string, state: "MH" | "GJ" | "KL" | "DL" | "KA" | "TG", demo?: boolean) => ({
  gstin, state, stateCode: gstin.slice(0, 2), legalName: "ENZI India", address: "Mumbai", ...(demo ? { demo } : {}),
});
const ctx = (over = {}) => ({ records: [rec("27AAEZD1234A1Z5", "MH", true)], issued: false, companyName: "ENZI India", ...over });
const next = (gstin: string) => ({ gstin, legalName: "ENZI India", address: "Mumbai" });

describe("state table", () => {
  it("has 36 entries with names, in order", () => {
    expect(Object.keys(STATE_CODES)).toHaveLength(36);
    expect(STATE_ABBRS).toEqual(Object.keys(STATE_CODES));
    expect(STATE_NAMES.TG).toBe("Telangana");
    expect(STATE_CODES.TG).toBe("36");
    expect(Object.values(STATE_CODES)).not.toContain("25");
  });
});

describe("check character", () => {
  it("reproduces the worked results", () => {
    expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V");
    expect(gstinCheckChar("24AAEZD1234A1Z")).toBe("8");
    expect(gstinCheckChar("27AAEZD1234B1Z")).toBe("0");
    expect(gstinCheckChar("33AAEZD1234A1Z")).toBe("9");
    expect(gstinCheckChar("32AAEZD1234A1Z")).toBe("B");
  });
  it("gives 2, 4, Y, 3 for the demo GSTINs", () => {
    expect(GST_REGISTRATIONS.map((r) => gstinCheckChar(r.gstin.slice(0, 14)))).toEqual(["2", "4", "Y", "3"]);
    expect(GST_REGISTRATIONS.some((r) => isValidGstin(r.gstin))).toBe(false);
  });
  it("isValidGstin", () => {
    expect(isValidGstin("27AAPFU0939F1ZV")).toBe(true);
    expect(isValidGstin("27AAPFU0939F1ZW")).toBe(false);
    expect(isValidGstin("short")).toBe(false);
  });
});

describe("schemas", () => {
  it("the constants and the seed parse", () => {
    for (const r of GST_REGISTRATIONS) expect(GstRegistrationSchema.safeParse(r).success).toBe(true);
    expect(gstSeed).toEqual(GST_REGISTRATIONS);
  });
  it("refuses demo:false and a state that does not match", () => {
    expect(GstRegistrationSchema.safeParse({ ...MH, demo: false }).success).toBe(false);
    expect(GstRegistrationSchema.safeParse({ ...MH, state: "GJ" }).success).toBe(false);
    expect(GstRegistrationSchema.safeParse({ ...MH, gstin: "27AAEZD1234B1Z0", demo: undefined }).success).toBe(true);
  });
  it("a record has no locationIds", () => {
    const r = { ...rec("27AAEZD1234B1Z0", "MH"), id: "gst-27", createdAt: "t", updatedAt: "t" };
    expect(GstinRecordSchema.safeParse(r).success).toBe(true);
    expect(GstinRecordSchema.safeParse({ ...r, gstin: "27AAEZD1234B1Z1" }).success).toBe(false);
  });
});

describe("gstinProblem", () => {
  it("empty and shape", () => {
    expect(gstinProblem(next("  "), ctx())).toBe("Enter the GSTIN.");
    expect(gstinProblem(next("ABC"), ctx())).toBe("Enter a 15-character GSTIN, like 27AAPFU0939F1ZV.");
  });
  it("normalises lowercase and spaces", () => {
    expect(gstinProblem(next(" 24aaezd1234a1z8 "), ctx())).toBeNull();
  });
  it("unknown state codes", () => {
    for (const c of ["00", "25", "28", "97", "99"]) {
      expect(gstinProblem(next(`${c}AAEZD1234A1Z8`), ctx())).toBe(`${c} is not a GST state code in use.`);
    }
  });
  it("check character", () => {
    expect(gstinProblem(next("24AAEZD1234A1Z0"), ctx())).toBe("This GSTIN's last character is wrong. It should be 8.");
  });
  it("one per state", () => {
    expect(gstinProblem(next("27AAEZD1234B1Z0"), ctx())).toBe("ENZI India already has a GSTIN for Maharashtra (27AAEZD1234A1Z5).");
  });
  it("edit rules", () => {
    const before = { gstin: "27AAEZD1234A1Z5", demo: true };
    expect(gstinProblem(next("27AAEZD1234A1Z5"), ctx({ before, issued: true }))).toBeNull();
    expect(gstinProblem(next("27AAEZD1234B1Z0"), ctx({ before, issued: true }))).toBe("Tax invoices already carry 27AAEZD1234A1Z5, so its number cannot change.");
    expect(gstinProblem(next("24AAEZD1234A1Z8"), ctx({ before }))).toBe("A GSTIN cannot move to another state. Add a new GSTIN for Gujarat instead.");
    expect(gstinProblem(next("27AAEZD1234B1Z0"), ctx({ before }))).toBeNull();
    expect(gstinProblem(next("27AAEZD1234B1Z1"), ctx({ before }))).toMatch(/should be 0/);
  });
  it("names", () => {
    expect(gstinProblem({ gstin: "24AAEZD1234A1Z8", legalName: " ", address: "x" }, ctx())).toBe("Enter the legal name.");
    expect(gstinProblem({ gstin: "24AAEZD1234A1Z8", legalName: "x", address: " " }, ctx())).toBe("Enter the registered address.");
  });
});

describe("registrationsFrom", () => {
  const locs = [
    { id: "loc-hq", kind: "office", country: "India", state: "MH" },
    { id: "loc-mill", kind: "mill", country: "India", state: "MH" },
    { id: "loc-sg", kind: "store", country: "Singapore", state: "MH" },
    { id: "loc-khan", kind: "store", country: "India", state: "DL" },
    { id: "loc-bhw", kind: "warehouse", country: "India", state: "MH" },
  ];
  it("derives site ids in locations order, [] when none", () => {
    const out = registrationsFrom([rec("27AAEZD1234A1Z5", "MH", true), rec("24AAEZD1234A1Z8", "GJ")], locs);
    expect(out[0].locationIds).toEqual(["loc-hq", "loc-bhw"]);
    expect(out[0].demo).toBe(true);
    expect(out[1].locationIds).toEqual([]);
    expect("demo" in out[1]).toBe(false);
  });
});

describe("default list arguments", () => {
  it("registrationFor and nextNumber use a given list", () => {
    const list = [{ ...MH, gstin: "24AAEZD1234A1Z8", state: "GJ" as const, stateCode: "24", locationIds: ["loc-x"] }];
    expect(registrationFor("loc-x", list).state).toBe("GJ");
    expect(() => registrationFor("loc-x")).toThrow("No GST registration for location loc-x");
    expect(nextNumber({ gstin: "24AAEZD1234A1Z8", fy: "2627", series: "W" }, [], list)).toBe("GJ-W-2627-000001");
    expect(nextNumber({ gstin: MH.gstin, fy: "2627", series: "W" }, [])).toBe("MH-W-2627-000001");
  });
});

describe("siteGstProblem", () => {
  const regs = [{ state: "MH" as const }];
  const site = { kind: "store", country: "India", state: "MH", pin: "400050" };
  it("returns the R7 sentences", () => {
    expect(siteGstProblem(site, regs, "ENZI India")).toBeNull();
    expect(siteGstProblem({ ...site, state: undefined }, regs, "ENZI India")).toEqual({ field: "state", message: "Choose the state this site is in." });
    expect(siteGstProblem({ ...site, pin: "40005" }, regs, "ENZI India")?.field).toBe("pin");
    expect(siteGstProblem({ ...site, pin: "040050" }, regs, "ENZI India")?.message).toBe("Enter the 6-digit PIN code, like 400050.");
    expect(siteGstProblem({ ...site, state: "KL" }, regs, "ENZI India")).toEqual({ field: "state", message: "ENZI India has no GSTIN for Kerala. Add one in Settings, GSTINs first." });
  });
  it("other sites are never checked", () => {
    expect(siteGstProblem({ kind: "mill", country: "India" }, regs, "ENZI India")).toBeNull();
    expect(siteGstProblem({ kind: "store", country: "Singapore" }, regs, "ENZI India")).toBeNull();
  });
});

describe("GST_ACCOUNTS", () => {
  it("has 5 rows, each in the starter chart", () => {
    expect(GST_ACCOUNTS.map((a) => a.code)).toEqual(["2200", "2210", "2220", "1400", "1410"]);
    for (const a of GST_ACCOUNTS) expect(STARTER_CHART.some((c) => c.code === a.code)).toBe(true);
  });
});
