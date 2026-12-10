import { describe, expect, it } from "vitest";

import { searchAll, type SearchData } from "./search";

const d = {
  pos: [],
  suppliers: [{ id: "s1", name: "Shree Textiles", country: "India", kind: "mill" }],
  materials: [],
  requisitions: [],
  rfqs: [],
  samples: [],
} as unknown as SearchData;

describe("search only shows areas the person can see", () => {
  it("every role that sees Buying gets results, the auditor included", () => {
    for (const role of ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "auditor"] as const) {
      expect(searchAll(d, "shree", { role }), role).toHaveLength(1);
    }
  });
  it("nobody signed in, or a switched-off account, gets nothing", () => {
    expect(searchAll(d, "shree", null)).toEqual([]);
    expect(searchAll(d, "shree", { role: "founder", status: "inactive" })).toEqual([]);
  });
  it("a missing person at runtime is treated as nobody", () => {
    expect(searchAll(d, "shree", undefined)).toEqual([]);
  });
});
