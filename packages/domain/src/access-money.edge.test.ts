// S6.1 edges: the seven Money actions in the access matrix, the auditor read-only in Money (plan S6.1 AC 1, ADR-053).
import { describe, expect, it } from "vitest";
import { ACTIONS, AREAS, ROLES, can, canSee } from "./access";
import { USER_ROLES, type UserRole } from "./masters";

const as = (role: UserRole, status: "active" | "inactive" = "active") => ({ role, status });
const who = (action: string) => USER_ROLES.filter((r) => can(as(r), action)).sort();

// Written out from the spec, not read back from access.ts.
const MONEY: Record<string, UserRole[]> = {
  "money.post": ["finance", "founder"],
  "period.close": ["finance", "founder"],
  "period.reopen": ["founder"],
  "payment.prepare": ["finance", "founder"],
  "payment.approve": ["founder", "finance"],
  "bank.verify": ["finance", "founder"],
  "adviser.confirm": ["finance", "founder"],
};
const KEYS = Object.keys(MONEY);
const SEES_MONEY: UserRole[] = ["founder", "finance", "auditor"];

describe("the seven Money actions are in the catalogue (AC 1)", () => {
  it.each(KEYS)("%s appears once, in the money area, with a non-blank label and description", (key) => {
    const found = ACTIONS.filter((a) => a.key === key);
    expect(found).toHaveLength(1);
    expect(found[0].area).toBe("money");
    expect(found[0].label.trim()).not.toBe("");
    expect(found[0].description.trim()).not.toBe("");
  });

  it("the money area holds exactly these seven actions and journal.control", () => {
    expect(ACTIONS.filter((a) => (a.area as string) === "money").map((a) => a.key).sort()).toEqual([...KEYS, "journal.control"].sort());
  });

  it("no action key or label is duplicated anywhere in the catalogue (the roles page keys rows by label)", () => {
    const keys = ACTIONS.map((a) => a.key as string);
    const labels = ACTIONS.map((a) => a.label);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("every role named on a Money action is a known role, listed once", () => {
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

describe("matrix: every role × the seven Money actions (AC 1)", () => {
  const CASES = KEYS.flatMap((key) => ROLES.map((r) => [key, r.id, MONEY[key].includes(r.id)] as const));

  it("the matrix covers every role", () => {
    expect(ROLES.map((r) => r.id).sort()).toEqual([...USER_ROLES].sort());
  });

  it.each(CASES)("%s × %s → %s; inactive → false", (key, role, expected) => {
    expect(can(as(role), key)).toBe(expected);
    expect(can(as(role, "inactive"), key)).toBe(false);
  });

  it.each(KEYS)("%s goes to exactly the spec's roles", (key) => {
    expect(who(key)).toEqual([...MONEY[key]].sort());
  });

  it("a user with no status counts as active for the new actions", () => {
    expect(can({ role: "finance" }, "money.post")).toBe(true);
    expect(can({ role: "finance" }, "payment.approve")).toBe(true);
    expect(can({ role: "founder" }, "period.reopen")).toBe(true);
  });

  it("null, undefined and unknown-role users are refused every Money action", () => {
    for (const key of KEYS) {
      expect(can(null, key), key).toBe(false);
      expect(can(undefined, key), key).toBe(false);
      expect(can({ role: "guest" as UserRole }, key), key).toBe(false);
    }
  });

  it("near-miss action keys are refused even for the founder", () => {
    for (const key of ["money", "money.Post", "period.reOpen", "period.reopen ", "payment.approve.all", "payments.approve", "bank.verified", ""]) {
      expect(can(as("founder"), key), JSON.stringify(key)).toBe(false);
    }
  });
});

describe("period reopen is founder only (AC 1)", () => {
  it("finance closes periods but cannot reopen them", () => {
    expect(can(as("finance"), "period.close")).toBe(true);
    expect(can(as("finance"), "period.reopen")).toBe(false);
  });

  it("the founder holds all seven; finance holds all but period.reopen", () => {
    for (const key of KEYS) expect(can(as("founder"), key), key).toBe(true);
    for (const key of KEYS) expect(can(as("finance"), key), key).toBe(key !== "period.reopen");
  });

  it("an inactive founder cannot reopen a period", () => {
    expect(can(as("founder", "inactive"), "period.reopen")).toBe(false);
  });
});

describe("the auditor is read-only in Money (AC 1)", () => {
  it("the auditor gets none of the seven new actions", () => {
    for (const key of KEYS) expect(can(as("auditor"), key), key).toBe(false);
  });

  it("the auditor still holds only read-only actions (attention.seeAll, audit.view)", () => {
    expect(ACTIONS.filter((a) => can(as("auditor"), a.key)).map((a) => a.key).sort()).toEqual(["attention.seeAll", "audit.view"]);
  });

  it("the money area lists exactly founder, finance and auditor, once each", () => {
    const roles = AREAS.find((a) => a.id === "money")!.roles as readonly string[];
    expect([...roles].sort()).toEqual([...SEES_MONEY].sort());
    expect(new Set(roles).size).toBe(roles.length);
  });

  it.each(USER_ROLES.map((r) => [r, SEES_MONEY.includes(r)] as const))("%s sees Money → %s; inactive never", (role, sees) => {
    expect(canSee(as(role), "money")).toBe(sees);
    expect(canSee(as(role, "inactive"), "money")).toBe(false);
  });

  it("every role holding a Money action can also see the Money area", () => {
    for (const key of KEYS) for (const r of MONEY[key]) expect(canSee(as(r), "money"), `${key} ${r}`).toBe(true);
  });
});

describe("role descriptions (AC 1)", () => {
  const desc = (id: UserRole) => ROLES.find((r) => r.id === id)!.description;

  it("the finance description mentions books, periods and payment runs", () => {
    expect(desc("finance")).toMatch(/\bbooks\b/i);
    expect(desc("finance")).toMatch(/\bperiods?\b/i);
    expect(desc("finance")).toMatch(/payment runs?/i);
  });

  it("the finance description still mentions supplier invoices", () => {
    expect(desc("finance")).toMatch(/supplier invoices/i);
  });

  it("no role description is blank", () => {
    for (const r of ROLES) expect(r.description.trim(), r.id).not.toBe("");
  });
});
