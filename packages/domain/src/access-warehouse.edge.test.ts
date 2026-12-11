// S4.1.1 edges: the warehouse area by role, the auditor read-only, no new actions (plan S4.1.1 AC 1, ADR-035 d1).
import { describe, expect, it } from "vitest";
import { ACTIONS, AREAS, ROLES, can, canSee } from "./access";
import { USER_ROLES, type UserRole } from "./masters";

const as = (role: UserRole, status: "active" | "inactive" = "active") => ({ role, status });

// Written out from the spec, not read back from access.ts.
// S4.2.6 fix round 1: sourcing reads Warehouse too (it holds receipt.post, so it records arrivals).
const SEES_WAREHOUSE: UserRole[] = ["founder", "sourcing", "qc", "warehouse", "auditor"];

describe("the warehouse area (AC 1)", () => {
  it("exists once, labelled Warehouse", () => {
    const wh = AREAS.filter((a) => a.id === "warehouse");
    expect(wh).toHaveLength(1);
    expect(wh[0].label).toBe("Warehouse");
  });

  it("lists exactly founder, sourcing, qc, warehouse and auditor, with no duplicate role", () => {
    const roles = AREAS.find((a) => a.id === "warehouse")!.roles as readonly string[];
    expect([...roles].sort()).toEqual([...SEES_WAREHOUSE].sort());
    expect(new Set(roles).size).toBe(roles.length);
  });

  it.each(ROLES.map((r) => [r.id, SEES_WAREHOUSE.includes(r.id)] as const))("%s (active) → sees=%s", (role, expected) => {
    expect(canSee(as(role), "warehouse")).toBe(expected);
  });

  it.each(ROLES.map((r) => r.id))("%s (inactive) does not see Warehouse", (role) => {
    expect(canSee(as(role, "inactive"), "warehouse")).toBe(false);
  });

  it("a user with no status given is treated like the existing tests (role alone decides)", () => {
    for (const r of SEES_WAREHOUSE) expect(canSee({ role: r }, "warehouse"), r).toBe(true);
    for (const r of USER_ROLES.filter((x) => !SEES_WAREHOUSE.includes(x))) expect(canSee({ role: r }, "warehouse"), r).toBe(false);
  });

  it("no user, a null user and a wrongly-cased role see nothing", () => {
    expect(canSee(null, "warehouse")).toBe(false);
    expect(canSee(undefined, "warehouse")).toBe(false);
    expect(canSee({ role: "Warehouse" as UserRole, status: "active" }, "warehouse")).toBe(false);
    expect(canSee({ role: "AUDITOR" as UserRole, status: "active" }, "warehouse")).toBe(false);
  });

  it("near-miss area ids are unknown and say no, even for the founder", () => {
    for (const area of ["Warehouse", "warehouses", "warehouse ", "/warehouse", ""]) expect(canSee(as("founder"), area), area).toBe(false);
  });
});

describe("the auditor is read-only in Warehouse (AC 1: no new actions)", () => {
  it("the warehouse area has no actions in the catalogue", () => {
    expect(ACTIONS.filter((a) => (a.area as string) === "warehouse")).toEqual([]);
  });

  it("the auditor still holds only the read-only attention.seeAll", () => {
    expect(ACTIONS.filter((a) => can(as("auditor"), a.key)).map((a) => a.key)).toEqual(["attention.seeAll"]);
  });

  it("the auditor's areas are the old ones plus warehouse, still not making", () => {
    expect(AREAS.filter((a) => canSee(as("auditor"), a.id)).map((a) => a.id).sort()).toEqual(
      ["attention", "buying", "money", "reports", "selling", "settings", "stock", "today", "warehouse"],
    );
    expect(canSee(as("auditor"), "making")).toBe(false);
  });
});

describe("other areas are unchanged by S4.1.1", () => {
  it("stock and selling keep their role lists", () => {
    const sees = (area: string) => USER_ROLES.filter((r) => canSee(as(r), area)).sort();
    expect(sees("stock")).toEqual(["auditor", "finance", "founder", "qc", "sourcing", "store", "support", "warehouse"]);
    expect(sees("selling")).toEqual(["auditor", "finance", "founder", "store", "support", "warehouse"]);
  });

  it("founder, qc and warehouse lose nothing; the qc user still does not see selling", () => {
    expect(AREAS.filter((a) => canSee(as("qc"), a.id)).map((a) => a.id).sort()).toEqual(
      ["attention", "buying", "making", "settings", "stock", "today", "warehouse"],
    );
    for (const a of AREAS) expect(canSee(as("founder"), a.id), a.id).toBe(true);
  });
});
