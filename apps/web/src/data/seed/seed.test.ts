import { AccountSchema } from "@enzi/domain/access";
import {
  CompanySchema,
  FxRateSchema,
  LocationSchema,
  MaterialSchema,
  SupplierSchema,
  UserSchema,
} from "@enzi/domain";
import type { ZodType } from "zod";
import { describe, expect, it } from "vitest";
import companies from "./companies.json";
import fx from "./fx.json";
import locations from "./locations.json";
import materials from "./materials.json";
import suppliers from "./suppliers.json";
import users from "./users.json";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };

function check(rows: Array<{ id: string }>, schema: ZodType) {
  for (const r of rows) {
    const res = schema.safeParse({ ...r, ...stamp });
    expect(res.success, `${r.id}: ${JSON.stringify(res.error?.issues)}`).toBe(true);
  }
  expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
}

describe("master seed", () => {
  it("is valid against the domain schemas with unique ids", () => {
    check(companies, CompanySchema);
    check(locations, LocationSchema);
    check(suppliers, SupplierSchema);
    check(materials, MaterialSchema);
    check(users, UserSchema);
    check(users, AccountSchema);
    check(fx, FxRateSchema);
  });

  it("matches the demo shape", () => {
    const kinds = (k: string) => locations.filter((l) => l.kind === k).length;
    expect(companies).toHaveLength(2);
    expect(kinds("store")).toBe(4);
    expect(kinds("factory")).toBe(4);
    expect(kinds("mill")).toBe(6);
    expect(locations.some((l) => l.name === "Bhiwandi warehouse")).toBe(true);
    expect(suppliers.length).toBeGreaterThanOrEqual(13);
    expect(materials.length).toBe(47);
    expect(new Set(suppliers.filter((s) => s.kind === "mill" || s.kind === "factory").map((s) => s.country)).size).toBe(8);
    expect(users.map((u) => u.role).sort()).toEqual(
      ["auditor", "designer", "finance", "founder", "hr", "qc", "sourcing", "store", "support", "warehouse"],
    );
  });
});
