import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BinSchema, LocationSchema } from "./masters";

// S4.1.3 AC3: BinSchema gets optional maxPieces (int > 0) and oneStyleColour (boolean); old data parses.
const bin = (extra: object) => BinSchema.safeParse({ code: "A-01-01", zone: "A", ...extra });

describe("BinSchema rule fields", () => {
  it("both fields are optional and absent after parse when not given", () => {
    const r = bin({});
    expect(r.success && r.data).toEqual({ code: "A-01-01", zone: "A" });
  });

  it.each([1, 2, 500, Number.MAX_SAFE_INTEGER])("maxPieces %s is accepted", (maxPieces) => {
    expect(bin({ maxPieces }).success).toBe(true);
  });

  it.each([0, -0, -1, 1.5, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, 1e21, "5", null])("maxPieces %s is refused", (maxPieces) => {
    expect(bin({ maxPieces }).success).toBe(false);
  });

  it("maxPieces undefined is the same as absent", () => {
    expect(bin({ maxPieces: undefined }).success).toBe(true);
  });

  it.each([true, false])("oneStyleColour %s is accepted and kept", (oneStyleColour) => {
    const r = bin({ oneStyleColour });
    expect(r.success && r.data.oneStyleColour).toBe(oneStyleColour);
  });

  it.each(["true", "yes", 1, 0, null])("oneStyleColour %s is refused (no coercion)", (oneStyleColour) => {
    expect(bin({ oneStyleColour }).success).toBe(false);
  });

  it("a bad rule on the second bin is reported at bins[1] in a location", () => {
    const loc = { id: "l1", createdAt: "x", updatedAt: "x", name: "WH", kind: "warehouse", country: "India", zones: [{ code: "A", name: "A", kind: "storage" }] };
    const r = LocationSchema.safeParse({ ...loc, bins: [{ code: "A-01", zone: "A", maxPieces: 10 }, { code: "A-02", zone: "A", maxPieces: 0 }] });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path).toEqual(["bins", 1, "maxPieces"]);
  });

  it("every seed location still parses, and no seed bin carries rule fields yet", () => {
    const seed = JSON.parse(readFileSync(new URL("../../../apps/web/src/data/seed/locations.json", import.meta.url), "utf8")) as Record<string, unknown>[];
    expect(seed.length).toBeGreaterThan(0);
    for (const l of seed) expect(LocationSchema.safeParse({ createdAt: "x", updatedAt: "x", ...l }).success, String(l.id)).toBe(true);
    const bins = seed.flatMap((l) => (l.bins as object[] | undefined) ?? []);
    expect(bins.length).toBeGreaterThan(0);
    for (const b of bins) expect(Object.keys(b).some((k) => k === "maxPieces" || k === "oneStyleColour")).toBe(false);
  });
});
