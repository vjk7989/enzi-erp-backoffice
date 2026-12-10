// S2.1.2 edges: location zones and bins (plan S2.1.2): zone kinds, bin codes unique per location, a bin's zone must exist.
import { describe, expect, it } from "vitest";
import { LOCATION_STATUSES, LocationSchema, ZONE_KINDS } from "./masters";

const base = { id: "l1", createdAt: "x", updatedAt: "x", name: "Store", kind: "store", country: "India" };
const zone = (code: string, kind = "storage") => ({ code, name: `Zone ${code.trim() || "blank"}`, kind });
const bin = (code: string, z: string) => ({ code, zone: z });
const parse = (extra: object) => LocationSchema.safeParse({ ...base, ...extra });
const paths = (extra: object) => {
  const r = parse(extra);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("zone kinds", () => {
  it("are exactly floor, backroom, returns, take-back and storage", () => {
    expect([...ZONE_KINDS].sort()).toEqual(["backroom", "floor", "returns", "storage", "take-back"]);
  });

  it.each(ZONE_KINDS)("accepts %s", (kind) => expect(parse({ zones: [zone("Z", kind)] }).success).toBe(true));

  it.each(["Floor", "take_back", "takeback", "", " floor"])("refuses %j", (kind) => {
    expect(parse({ zones: [zone("Z", kind)] }).success).toBe(false);
  });
});

describe("a location with no zones", () => {
  it("is valid with the keys absent, empty, or zones without bins", () => {
    expect(parse({}).success).toBe(true);
    expect(parse({ zones: [], bins: [] }).success).toBe(true);
    expect(parse({ zones: [zone("A")], bins: [] }).success).toBe(true);
  });

  it("cannot hold a bin: every bin is flagged on its zone", () => {
    expect(paths({ zones: [], bins: [bin("A-01", "A"), bin("A-02", "A")] })).toEqual(["bins.0.zone", "bins.1.zone"]);
  });
});

describe("bin codes are unique within a location", () => {
  it("flags the second use, not the first", () => {
    expect(paths({ zones: [zone("A")], bins: [bin("A-01", "A"), bin("A-02", "A"), bin("A-01", "A")] })).toEqual(["bins.2.code"]);
  });

  it("a code used three times is flagged twice", () => {
    expect(paths({ zones: [zone("A")], bins: [bin("A-01", "A"), bin("A-01", "A"), bin("A-01", "A")] })).toEqual(["bins.1.code", "bins.2.code"]);
  });

  it("a code that differs only by letter case is the same bin label", () => {
    expect(parse({ zones: [zone("A")], bins: [bin("A-01-03", "A"), bin("a-01-03", "A")] }).success).toBe(false);
  });

  it("a code that differs only by surrounding spaces is the same bin", () => {
    expect(paths({ zones: [zone("A")], bins: [bin("A-01", "A"), bin(" A-01 ", "A")] })).toEqual(["bins.1.code"]);
  });

  it("the same code in two different locations is fine (unique per location only)", () => {
    expect(parse({ zones: [zone("A")], bins: [bin("A-01", "A")] }).success).toBe(true);
    expect(parse({ id: "l2", zones: [zone("A")], bins: [bin("A-01", "A")] }).success).toBe(true);
  });

  it("a duplicate code in a missing zone reports both problems", () => {
    expect(paths({ zones: [zone("A")], bins: [bin("A-01", "A"), bin("A-01", "B")] }).sort()).toEqual(["bins.1.code", "bins.1.zone"]);
  });
});

describe("a bin's zone must exist", () => {
  it("refuses a zone whose code differs only by case", () => {
    expect(paths({ zones: [zone("FLOOR", "floor")], bins: [bin("F-01", "floor")] })).toEqual(["bins.0.zone"]);
  });

  it("refuses an empty zone", () => {
    expect(parse({ zones: [zone("A")], bins: [bin("A-01", "")] }).success).toBe(false);
  });

  it("a zone code with spaces round it still holds the bins that name it (the form takes the bin's zone from the zone code as typed)", () => {
    const r = parse({ zones: [zone(" A ")], bins: [bin("A-01", " A ")] });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.bins![0].zone).toBe(r.data.zones![0].code);
  });

  it("a bin may name a trimmed zone code typed with spaces", () => {
    expect(parse({ zones: [zone(" A ")], bins: [bin("A-01", "A")] }).success).toBe(true);
  });
});

describe("whitespace codes and names", () => {
  it.each(["", " ", "   ", "\t"])("refuses zone code %j", (code) => {
    expect(paths({ zones: [zone(code)] })).toContain("zones.0.code");
  });

  it.each(["", " ", "   ", "\t"])("refuses bin code %j", (code) => {
    expect(paths({ zones: [zone("A")], bins: [bin(code, "A")] })).toContain("bins.0.code");
  });

  it("refuses a blank zone name", () => {
    expect(paths({ zones: [{ code: "A", name: "   ", kind: "floor" }] })).toEqual(["zones.0.name"]);
  });

  it("stores zone and bin codes trimmed", () => {
    const r = parse({ zones: [zone("  A  ")], bins: [bin("  A-01  ", "A")] });
    expect(r.success && r.data.zones![0].code).toBe("A");
    expect(r.success && r.data.bins![0].code).toBe("A-01");
  });

  it("two zone codes that differ only by spaces are the same zone", () => {
    expect(paths({ zones: [zone("A"), zone(" A ")] })).toEqual(["zones.1.code"]);
  });
});

describe("status", () => {
  it("is active or inactive, or absent", () => {
    expect([...LOCATION_STATUSES].sort()).toEqual(["active", "inactive"]);
    for (const status of LOCATION_STATUSES) expect(parse({ status }).success).toBe(true);
    expect(parse({}).success).toBe(true);
  });

  it.each(["closed", "Active", ""])("refuses %j", (status) => expect(parse({ status }).success).toBe(false));
});
