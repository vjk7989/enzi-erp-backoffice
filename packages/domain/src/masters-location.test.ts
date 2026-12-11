import { LocationSchema } from "./masters";

const base = { id: "l1", createdAt: "x", updatedAt: "x", name: "Store", kind: "store", country: "India" };
const zones = [
  { code: "A", name: "Rack A", kind: "storage" },
  { code: "B", name: "Rack B", kind: "storage" },
];

describe("Location layout", () => {
  it("accepts a location with no zones or bins, and one with both", () => {
    expect(LocationSchema.safeParse(base).success).toBe(true);
    const full = { ...base, city: "Mumbai", status: "active", zones, bins: [{ code: "A-01-01", zone: "A" }, { code: "B-01-01", zone: "B" }] };
    expect(LocationSchema.safeParse(full).success).toBe(true);
  });
  it("rejects a bin code used twice, even in different zones", () => {
    const r = LocationSchema.safeParse({ ...base, zones, bins: [{ code: "A-01-01", zone: "A" }, { code: "A-01-01", zone: "B" }] });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path).toEqual(["bins", 1, "code"]);
  });
  it("rejects a bin whose zone does not exist, and bins when there are no zones", () => {
    expect(LocationSchema.safeParse({ ...base, zones, bins: [{ code: "C-01", zone: "C" }] }).success).toBe(false);
    expect(LocationSchema.safeParse({ ...base, bins: [{ code: "C-01", zone: "C" }] }).success).toBe(false);
  });
  it("rejects a zone code used twice, an unknown zone kind and a blank bin code", () => {
    expect(LocationSchema.safeParse({ ...base, zones: [zones[0], zones[0]] }).success).toBe(false);
    expect(LocationSchema.safeParse({ ...base, zones: [{ code: "A", name: "x", kind: "attic" }] }).success).toBe(false);
    expect(LocationSchema.safeParse({ ...base, zones, bins: [{ code: " ", zone: "A" }] }).success).toBe(false);
  });
  it("bin rules are optional, maxPieces a positive whole number", () => {
    const bin = (extra: object) => LocationSchema.safeParse({ ...base, zones, bins: [{ code: "A-01-01", zone: "A", ...extra }] }).success;
    expect(bin({})).toBe(true);
    expect(bin({ maxPieces: 50, oneStyleColour: true })).toBe(true);
    expect(bin({ maxPieces: 0 })).toBe(false);
    expect(bin({ maxPieces: 1.5 })).toBe(false);
    expect(bin({ oneStyleColour: "yes" })).toBe(false);
  });
});
