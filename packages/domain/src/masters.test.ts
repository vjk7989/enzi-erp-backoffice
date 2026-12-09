import { describe, expect, it } from "vitest";
import { MaterialSchema, SupplierSchema, nextNumber } from "./masters";

const stamp = { id: "x", createdAt: "2026-01-01", updatedAt: "2026-01-01" };

describe("nextNumber", () => {
  it("starts at 1 when empty", () => {
    expect(nextNumber("PO-IN", [])).toBe("PO-IN-000001");
  });
  it("increments the highest and ignores other prefixes", () => {
    expect(nextNumber("PO-IN", ["PO-IN-000212", "PO-IN-000009", "PO-SG-000900", "junk"])).toBe("PO-IN-000213");
  });
});

describe("schemas", () => {
  it("rejects a bad supplier", () => {
    const r = SupplierSchema.safeParse({ ...stamp, name: "", kind: "x", rating: 9 });
    expect(r.success).toBe(false);
  });
  it("accepts a material", () => {
    expect(
      MaterialSchema.safeParse({ ...stamp, kind: "fabric", code: "F1", name: "Jersey", uom: "m" }).success,
    ).toBe(true);
  });
});
