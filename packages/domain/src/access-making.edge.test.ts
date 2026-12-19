// S5.1 edges: the six Making actions in the access matrix, the auditor read-only in Making (plan S5.1 AC 1, ADR-044).
import { describe, expect, it } from "vitest";
import { ACTIONS, AREAS, ROLES, can, canSee } from "./access";
import { USER_ROLES, type UserRole } from "./masters";

const as = (role: UserRole, status: "active" | "inactive" = "active") => ({ role, status });
const who = (action: string) => USER_ROLES.filter((r) => can(as(r), action)).sort();

// Written out from the spec, not read back from access.ts.
const MAKING: Record<string, UserRole[]> = {
  "techpack.edit": ["designer", "founder"],
  "techpack.approve": ["founder"],
  "production.manage": ["sourcing", "founder"],
  "production.writeOff": ["founder"],
  "inspection.manage": ["qc", "sourcing", "founder"],
  "inspection.record": ["qc", "founder"],
  "inspection.reinspect": ["qc"],
};
const KEYS = Object.keys(MAKING);
const SEES_MAKING: UserRole[] = ["founder", "sourcing", "designer", "qc", "auditor"];

describe("the six Making actions are in the catalogue (AC 1)", () => {
  it.each(KEYS)("%s appears once, in the making area, with a non-blank label and description", (key) => {
    const found = ACTIONS.filter((a) => a.key === key);
    expect(found).toHaveLength(1);
    expect(found[0].area).toBe("making");
    expect(found[0].label.trim()).not.toBe("");
    expect(found[0].description.trim()).not.toBe("");
  });

  it("the making area holds exactly these seven actions", () => {
    expect(ACTIONS.filter((a) => (a.area as string) === "making").map((a) => a.key).sort()).toEqual([...KEYS].sort());
  });

  it("no action key or label is duplicated anywhere in the catalogue (the roles page keys rows by label)", () => {
    const keys = ACTIONS.map((a) => a.key as string);
    const labels = ACTIONS.map((a) => a.label);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("every role named on a Making action is a known role, listed once", () => {
    for (const key of KEYS) {
      const roles = ACTIONS.find((a) => a.key === key)!.roles as readonly string[];
      expect(new Set(roles).size, key).toBe(roles.length);
      for (const r of roles) expect(USER_ROLES as readonly string[], `${key} ${r}`).toContain(r);
    }
  });

  it("demo.reset stays the last action", () => {
    expect(ACTIONS.at(-1)!.key).toBe("demo.reset");
  });
});

describe("matrix: every role × the six Making actions (AC 1)", () => {
  const CASES = KEYS.flatMap((key) => ROLES.map((r) => [key, r.id, MAKING[key].includes(r.id)] as const));

  it("the matrix covers every role, support, store and auditor included", () => {
    expect(ROLES.map((r) => r.id).sort()).toEqual([...USER_ROLES].sort());
    for (const r of ["support", "store", "auditor", "warehouse", "finance"] as const) expect(USER_ROLES).toContain(r);
  });

  it.each(CASES)("%s × %s → %s; inactive → false", (key, role, expected) => {
    expect(can(as(role), key)).toBe(expected);
    expect(can(as(role, "inactive"), key)).toBe(false);
  });

  it.each(KEYS)("%s goes to exactly the spec's roles", (key) => {
    expect(who(key)).toEqual([...MAKING[key]].sort());
  });

  it("a user with no status counts as active for the new actions", () => {
    expect(can({ role: "designer" }, "techpack.edit")).toBe(true);
    expect(can({ role: "qc" }, "inspection.reinspect")).toBe(true);
    expect(can({ role: "sourcing" }, "production.manage")).toBe(true);
  });

  it("null, undefined and unknown-role users are refused every Making action", () => {
    for (const key of KEYS) {
      expect(can(null, key), key).toBe(false);
      expect(can(undefined, key), key).toBe(false);
      expect(can({ role: "guest" as UserRole }, key), key).toBe(false);
    }
  });

  it("near-miss action keys are refused even for the founder", () => {
    for (const key of ["techpack", "techpack.Edit", "inspection.reInspect", "inspection.reinspect ", "production.manage.all", ""]) {
      expect(can(as("founder"), key), JSON.stringify(key)).toBe(false);
    }
  });
});

describe("re-inspection is qc only (AC 1)", () => {
  it("the founder does NOT hold inspection.reinspect, though the founder holds the other five", () => {
    expect(can(as("founder"), "inspection.reinspect")).toBe(false);
    for (const key of KEYS.filter((k) => k !== "inspection.reinspect")) expect(can(as("founder"), key), key).toBe(true);
  });

  it("an inactive qc user cannot re-inspect", () => {
    expect(can(as("qc", "inactive"), "inspection.reinspect")).toBe(false);
  });

  it("the designer edits tech packs but cannot approve them", () => {
    expect(can(as("designer"), "techpack.edit")).toBe(true);
    expect(can(as("designer"), "techpack.approve")).toBe(false);
  });
});

describe("the auditor is read-only in Making (AC 1, ADR-044)", () => {
  it("the auditor gets none of the six new actions", () => {
    for (const key of KEYS) expect(can(as("auditor"), key), key).toBe(false);
  });

  it("the auditor still holds only read-only actions (attention.seeAll, audit.view)", () => {
    expect(ACTIONS.filter((a) => can(as("auditor"), a.key)).map((a) => a.key).sort()).toEqual(["attention.seeAll", "audit.view"]);
  });

  it("the making area lists exactly founder, sourcing, designer, qc and auditor, once each", () => {
    const roles = AREAS.find((a) => a.id === "making")!.roles as readonly string[];
    expect([...roles].sort()).toEqual([...SEES_MAKING].sort());
    expect(new Set(roles).size).toBe(roles.length);
  });

  it.each(USER_ROLES.map((r) => [r, SEES_MAKING.includes(r)] as const))("%s sees Making → %s; inactive never", (role, sees) => {
    expect(canSee(as(role), "making")).toBe(sees);
    expect(canSee(as(role, "inactive"), "making")).toBe(false);
  });

  it("every role holding a Making action can also see the Making area", () => {
    for (const key of KEYS) for (const r of MAKING[key]) expect(canSee(as(r), "making"), `${key} ${r}`).toBe(true);
  });

  it("store, support, finance and warehouse still do not see Making", () => {
    for (const r of ["store", "support", "finance", "warehouse"] as const) expect(canSee(as(r), "making"), r).toBe(false);
  });
});

describe("role descriptions (AC 1)", () => {
  const desc = (id: UserRole) => ROLES.find((r) => r.id === id)!.description;

  it("the designer's description mentions tech packs", () => {
    expect(desc("designer")).toMatch(/tech packs?/i);
  });

  it("the qc description mentions inspections", () => {
    expect(desc("qc")).toMatch(/inspection/i);
  });

  it("no role description is blank", () => {
    for (const r of ROLES) expect(r.description.trim(), r.id).not.toBe("");
  });
});
