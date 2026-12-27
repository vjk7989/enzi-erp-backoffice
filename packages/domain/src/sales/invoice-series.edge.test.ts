// S3.2.6 edge cases: the store till series KM, IN, JH next to W, BD, CN (ADR-034 decision 3).
import { describe, expect, it } from "vitest";
import { GST_REGISTRATIONS, registrationFor } from "./gst";
import { NUMBER_SERIES, TaxInvoiceSchema, nextNumber, type NumberSeries } from "./invoice";

const MH = registrationFor("loc-store-bandra").gstin;
const DL = registrationFor("loc-store-khan").gstin;
const STORE: NumberSeries[] = ["BD", "KM", "IN", "JH"];

describe("number series after S3.2.6", () => {
  it("lists W, the four store series, B (business, E25.3) and CN, each once", () => {
    expect([...NUMBER_SERIES].sort()).toEqual(["B", "BD", "CN", "IN", "JH", "KM", "W"]);
    expect(new Set(NUMBER_SERIES).size).toBe(NUMBER_SERIES.length);
  });

  it("every series under every GSTIN gives exactly 16 characters, which the schema accepts", () => {
    for (const r of GST_REGISTRATIONS) {
      for (const series of NUMBER_SERIES) {
        const n = nextNumber({ gstin: r.gstin, fy: "2627", series }, []);
        expect(n, `${r.state} ${series}`).toHaveLength(16);
        expect(TaxInvoiceSchema.shape.number.safeParse(n).success).toBe(true);
      }
    }
  });

  it.each(STORE)("store series %s has width 5: 00001 first, 99999 last, then full", (series) => {
    const fy = "2627";
    expect(nextNumber({ gstin: DL, fy, series }, [])).toBe(`DL-${series}-2627-00001`);
    expect(nextNumber({ gstin: DL, fy, series }, [`DL-${series}-2627-99998`])).toBe(`DL-${series}-2627-99999`);
    expect(() => nextNumber({ gstin: DL, fy, series }, [`DL-${series}-2627-99999`])).toThrow(/full/);
  });

  it("a store series ignores numbers of another store series and of W with the same digits", () => {
    const existing = ["DL-KM-2627-00041", "DL-BD-2627-00099", "DL-W-2627-000500", "DL-JH-2627-00007"];
    expect(nextNumber({ gstin: DL, fy: "2627", series: "KM" }, existing)).toBe("DL-KM-2627-00042");
    expect(nextNumber({ gstin: DL, fy: "2627", series: "IN" }, existing)).toBe("DL-IN-2627-00001");
    expect(nextNumber({ gstin: DL, fy: "2627", series: "JH" }, existing)).toBe("DL-JH-2627-00008");
  });

  it("a KM number with a 6-digit tail (wrong width) is not counted", () => {
    expect(nextNumber({ gstin: DL, fy: "2627", series: "KM" }, ["DL-KM-2627-000900"])).toBe("DL-KM-2627-00001");
  });

  it("the same store series under two GSTINs counts independently", () => {
    const existing = ["DL-KM-2627-00010"];
    expect(nextNumber({ gstin: MH, fy: "2627", series: "KM" }, existing)).toBe("MH-KM-2627-00001");
    expect(nextNumber({ gstin: DL, fy: "2627", series: "KM" }, existing)).toBe("DL-KM-2627-00011");
  });

  it("a new financial year restarts a store series at 1", () => {
    expect(nextNumber({ gstin: DL, fy: "2728", series: "KM" }, ["DL-KM-2627-00321"])).toBe("DL-KM-2728-00001");
  });
});
