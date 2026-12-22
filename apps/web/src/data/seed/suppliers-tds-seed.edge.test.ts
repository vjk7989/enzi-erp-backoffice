// E20.3 edges: TDS sections in the supplier seed.
import { SupplierSchema } from "@enzi/domain";
import { TDS_SECTION_CODES } from "@enzi/domain/finance/tds";
import { describe, expect, it } from "vitest";
import seed from "./suppliers.json";

const rows = seed as Array<(typeof seed)[number] & { tdsSection?: string; pan?: string }>;
const withSection = rows.filter((s) => "tdsSection" in s);

describe("supplier seed TDS sections", () => {
  it("exactly five suppliers have a section: Kavya and Threadline 194C; Shree, Metro and PackCraft 194Q", () => {
    expect(withSection.map((s) => [s.id, s.tdsSection]).sort()).toEqual([
      ["sup-kavya", "194C"],
      ["sup-metro", "194Q"],
      ["sup-packcraft", "194Q"],
      ["sup-shree", "194Q"],
      ["sup-threadline", "194C"],
    ]);
  });

  it("every seeded section is a valid code", () => {
    for (const s of withSection) expect(TDS_SECTION_CODES, s.id).toContain(s.tdsSection);
  });

  it("no non-Indian supplier has a section", () => {
    expect(rows.filter((s) => s.country !== "India" && "tdsSection" in s).map((s) => s.id)).toEqual([]);
  });

  it("every seeded supplier still parses", () => {
    for (const s of rows) {
      expect(SupplierSchema.safeParse({ ...s, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }).success, s.id).toBe(true);
    }
  });
});
