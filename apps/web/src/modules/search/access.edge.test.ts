// S1.20.4c edges: search returns nothing for a null or inactive user, or one who cannot see Buying (ADR-030).
import { AREAS, ROLES, canSee } from "@enzi/domain/access";
import type { UserRole } from "@enzi/domain";
import { describe, expect, it } from "vitest";

import { searchAll, type SearchData } from "./search";

const d = {
  pos: [{ id: "p1", number: "PO-IN-000212", supplierId: "s1", purpose: "Pace Tee", lines: [{ materialId: "m1" }] }],
  suppliers: [{ id: "s1", name: "Shree Textiles Surat", country: "India", kind: "mill" }],
  materials: [{ id: "m1", name: "Single jersey 180 gsm", colour: "Ember", code: "FAB-JER-EMB" }],
  requisitions: [{ id: "r1", number: "REQ-000002", reason: "Core jersey for the autumn restock", lines: [{ description: "Single jersey" }] }],
  rfqs: [{ id: "q1", number: "RFQ-000001", title: "Jersey", supplierIds: ["s1"] }],
  samples: [{ id: "x1", number: "SMP-000001", materialId: "m1", supplierId: "s1" }],
} as unknown as SearchData;

const active = (role: UserRole) => ({ role, status: "active" as const });

describe("searchAll: who gets results", () => {
  it("a null user gets nothing, even for a query that matches every group", () => {
    expect(searchAll(d, "jersey", null)).toEqual([]);
    expect(searchAll(d, "PO-IN-000212", null)).toEqual([]);
  });

  it("a user missing at run time (undefined) counts as nobody", () => {
    expect(searchAll(d, "jersey", undefined)).toEqual([]);
  });

  it("an inactive user gets nothing, the founder included", () => {
    for (const r of ROLES) expect(searchAll(d, "jersey", { role: r.id, status: "inactive" }), r.id).toEqual([]);
  });

  it("a user whose role cannot see Buying gets nothing", () => {
    expect(searchAll(d, "jersey", { role: "admin" as UserRole, status: "active" })).toEqual([]);
    expect(searchAll(d, "jersey", { role: "__proto__" as UserRole, status: "active" })).toEqual([]);
  });

  it.each(ROLES.map((r) => r.id))("%s gets results iff canSee(buying)", (role) => {
    expect(searchAll(d, "jersey", active(role)).length > 0).toBe(canSee(active(role), "buying"));
  });

  it("the auditor sees Buying, so search returns the same results as for the founder", () => {
    expect(AREAS.find((a) => a.id === "buying")!.roles).toContain("auditor");
    const auditor = searchAll(d, "jersey", active("auditor"));
    expect(auditor.length).toBeGreaterThan(0);
    expect(auditor).toEqual(searchAll(d, "jersey", active("founder")));
  });

  it("a user with no status field counts as active", () => {
    expect(searchAll(d, "jersey", { role: "qc" }).length).toBeGreaterThan(0);
  });

  it("an empty query gives nothing for an allowed user too", () => {
    expect(searchAll(d, "   ", active("founder"))).toEqual([]);
  });

  it("a role change mid-session takes effect on the next search", () => {
    const u: { role: UserRole; status: "active" | "inactive" } = active("auditor");
    expect(searchAll(d, "jersey", u).length).toBeGreaterThan(0);
    u.status = "inactive";
    expect(searchAll(d, "jersey", u)).toEqual([]);
    u.status = "active";
    u.role = "admin" as UserRole;
    expect(searchAll(d, "jersey", u)).toEqual([]);
  });
});
