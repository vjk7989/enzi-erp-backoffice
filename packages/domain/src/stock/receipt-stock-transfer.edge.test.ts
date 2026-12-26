// E31.7 edge cases: the one release function, with a transfer as the source.
import { describe, expect, it } from "vitest";
import { releaseStock, type ReleaseInput } from "./receipt-stock";

const base: ReleaseInput = {
  source: { type: "transfer", id: "tr-1" },
  skuId: "sku-a",
  locationId: "loc-a",
  ownerId: "co-in",
  from: "awaiting-inspection",
  to: "ready",
  qty: 3,
  at: "2026-12-11T00:00:00.000Z",
  by: { id: "u", name: "QC", role: "qc" } as ReleaseInput["by"],
};

describe("edge: releaseStock with a transfer source", () => {
  it("differs from a receipt decision only in the document it is written against", () => {
    const strip = (i: ReleaseInput) => releaseStock(i).map((m) => ({ ...m, refType: "", refId: "" }));
    expect(strip(base)).toEqual(strip({ ...base, source: { type: "receipt", id: "rcp-1" } }));
    expect(releaseStock({ ...base, from: "held", to: "rejected", defectTypeId: "def-stain" }).map((m) => [m.refType, m.refId, m.state, m.qty])).toEqual([
      ["transfer", "tr-1", "held", -3],
      ["transfer", "tr-1", "rejected", 3],
    ]);
  });

  it("keeps the same refusals: right, whole pieces, above zero, held to held", () => {
    expect(() => releaseStock({ ...base, by: { ...base.by, role: "warehouse" } })).toThrow(/Only quality control or the founder/);
    expect(() => releaseStock({ ...base, qty: 1.5 })).toThrow(/whole pieces/);
    expect(() => releaseStock({ ...base, qty: 0 })).toThrow();
    expect(() => releaseStock({ ...base, qty: -1 })).toThrow();
    expect(() => releaseStock({ ...base, from: "held", to: "held" })).toThrow(/cannot go to held/);
  });
});
