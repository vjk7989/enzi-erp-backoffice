import {
  CompanySchema,
  FxRateSchema,
  LocationSchema,
  MaterialSchema,
  SupplierSchema,
  UserSchema,
} from "@enzi/domain";
import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import { can, type Action } from "../permissions";
import companies from "./companies.json";
import fx from "./fx.json";
import locations from "./locations.json";
import materials from "./materials.json";
import suppliers from "./suppliers.json";
import users from "./users.json";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const all: Record<string, Array<{ id: string }>> = { companies, fx, locations, materials, suppliers, users };

describe("seed: schema validity", () => {
  it.each([
    ["companies", companies, CompanySchema],
    ["locations", locations, LocationSchema],
    ["suppliers", suppliers, SupplierSchema],
    ["materials", materials, MaterialSchema],
    ["users", users, UserSchema],
    ["fx", fx, FxRateSchema],
  ] as Array<[string, Array<{ id: string }>, ZodType]>)("%s rows parse", (_name, rows, schema) => {
    expect(rows.length).toBeGreaterThan(0);
    const bad = rows.filter((r) => !schema.safeParse({ ...r, ...stamp }).success).map((r) => r.id);
    expect(bad).toEqual([]);
  });

  it("seed rows do not carry timestamps (the repository stamps them)", () => {
    for (const rows of Object.values(all)) {
      for (const r of rows) {
        expect(r).not.toHaveProperty("createdAt");
        expect(r).not.toHaveProperty("updatedAt");
      }
    }
  });
});

describe("seed: ids", () => {
  it("ids are unique across all collections", () => {
    const ids = Object.values(all).flatMap((rows) => rows.map((r) => r.id));
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });
  it("ids are non-empty and trimmed", () => {
    for (const rows of Object.values(all)) for (const r of rows) expect(r.id).toMatch(/^\S+$/);
  });
  it("material codes are unique", () => {
    const codes = materials.map((m) => m.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe("seed: supplier references", () => {
  const countries = new Set([...locations.map((l) => l.country), ...companies.map((c) => c.country)]);
  const fxCurrencies = new Set(fx.flatMap((r) => [r.from, r.to]));

  it("every supplier country is a known location or company country", () => {
    expect(suppliers.filter((s) => !countries.has(s.country)).map((s) => s.id)).toEqual([]);
  });

  it("every mill/factory supplier has a location of the same kind in its country", () => {
    const missing = suppliers
      .filter((s) => s.kind === "mill" || s.kind === "factory")
      .filter((s) => !locations.some((l) => l.kind === s.kind && l.country === s.country))
      .map((s) => s.id);
    expect(missing).toEqual([]);
  });

  it("a location named after a supplier (loc-<x> for sup-<x>) agrees on kind and country", () => {
    for (const s of suppliers) {
      const loc = locations.find((l) => l.id === s.id.replace(/^sup-/, "loc-"));
      if (!loc) continue;
      expect({ id: s.id, kind: loc.kind, country: loc.country }).toEqual({ id: s.id, kind: s.kind, country: s.country });
    }
  });

  it("every supplier currency can be converted (has an fx rate)", () => {
    expect(suppliers.filter((s) => !fxCurrencies.has(s.currency)).map((s) => s.id)).toEqual([]);
  });

  it("every company currency has an fx rate", () => {
    expect(companies.filter((c) => !fxCurrencies.has(c.currency)).map((c) => c.id)).toEqual([]);
  });

  it("suppliers in a company's country bill in that company's currency", () => {
    for (const c of companies) {
      for (const s of suppliers.filter((x) => x.country === c.country)) {
        expect({ id: s.id, currency: s.currency }).toEqual({ id: s.id, currency: c.currency });
      }
    }
  });

  it("fx rates never convert a currency to itself", () => {
    expect(fx.filter((r) => r.from === r.to).map((r) => r.id)).toEqual([]);
  });
});

describe("seed: users cover permission rules", () => {
  const actions: Action[] = ["po.raise", "po.changePrice", "sample.approve", "stock.adjust"];

  it.each(actions)("at least one seed user may %s", (action) => {
    expect(users.some((u) => can(u as Parameters<typeof can>[0], action))).toBe(true);
  });

  it.each(actions)("at least one seed user may not %s", (action) => {
    expect(users.some((u) => !can(u as Parameters<typeof can>[0], action))).toBe(true);
  });

  it("includes every role named by the rules", () => {
    const roles = new Set(users.map((u) => u.role));
    for (const r of ["founder", "sourcing", "designer", "finance", "qc", "warehouse"]) expect(roles.has(r)).toBe(true);
  });

  it("the first (default) user is the founder", () => {
    expect(users[0].role).toBe("founder");
  });
});
