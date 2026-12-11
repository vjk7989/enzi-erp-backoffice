// S3.1.3: the demo GST registrations seed, checked from apps/web.
import seed from "@/src/data/seed/selling/gst-registrations.json";

const STATE_CODES: Record<string, string> = { MH: "27", DL: "07", KA: "29", TG: "36" };

describe("seed/selling/gst-registrations.json", () => {
  it("has one demo registration per state MH, DL, KA, TG", () => {
    expect(seed.map((r) => r.state)).toEqual(["MH", "DL", "KA", "TG"]);
  });
  it("GSTINs are format-valid, unique, start with the state code and are marked demo", () => {
    expect(new Set(seed.map((r) => r.gstin)).size).toBe(seed.length);
    for (const r of seed) {
      expect(r.gstin).toMatch(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/);
      expect(r.stateCode).toBe(STATE_CODES[r.state]);
      expect(r.gstin.startsWith(r.stateCode)).toBe(true);
      expect(r.legalName).toContain("(demo)");
      expect(r.demo).toBe(true);
    }
  });
  it("covers each location exactly once", () => {
    const ids = seed.flatMap((r) => r.locationIds);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(["loc-bhiwandi", "loc-hq", "loc-store-bandra", "loc-store-indira", "loc-store-jubilee", "loc-store-khan"]);
  });
});
