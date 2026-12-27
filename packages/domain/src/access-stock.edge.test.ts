// S2.1.2 edges: the store role, the new Stock actions and the stock area (plan S2.1.2, ADR-030 + addenda, ADR-032).
import { describe, expect, it } from "vitest";
import { ACTIONS, AREAS, ROLES, can, canSee } from "./access";
import { USER_ROLES, type UserRole } from "./masters";

const as = (role: UserRole, status: "active" | "inactive" = "active") => ({ role, status });
const who = (action: string) => USER_ROLES.filter((r) => can(as(r), action)).sort();
const sees = (area: string) => USER_ROLES.filter((r) => canSee(as(r), area)).sort();
const ROLE_IDS = ROLES.map((r) => r.id);

// The matrix for the new actions, as access.ts defines it and as the plan intends it.
const NEW_ACTIONS: Record<string, UserRole[]> = {
  "style.manage": ["founder", "sourcing"],
  "location.manage": ["founder"],
  "transfer.request": ["founder", "sourcing", "store", "warehouse"],
  "transfer.dispatch": ["founder", "warehouse"],
  "transfer.receive": ["founder", "store", "warehouse"],
  "transfer.resolve": ["founder", "store", "warehouse"],
  "stock.count": ["founder", "store", "warehouse"],
  "stock.release": ["founder", "qc"],
  "stockLevels.manage": ["founder", "sourcing"],
};
const NEW_KEYS = Object.keys(NEW_ACTIONS);

describe("the store role", () => {
  it("exists once, labelled 'Store manager', with a description", () => {
    const store = ROLES.filter((r) => r.id === "store");
    expect(store).toHaveLength(1);
    expect(store[0].label).toBe("Store manager");
    expect(store[0].description.trim()).not.toBe("");
  });

  // S3.1.1 (ADR-034): the store manager gains Selling.
  // E39.1: and Staff, for the own store.
  it("sees exactly today, attention, stock, selling, staff and settings", () => {
    expect(AREAS.filter((a) => canSee(as("store"), a.id)).map((a) => a.id).sort()).toEqual(["attention", "selling", "settings", "staff", "stock", "today"]);
  });

  it.each(["buying", "warehouse", "making", "money", "payroll", "reports"])("does not see %s", (area) => {
    expect(canSee(as("store"), area)).toBe(false);
  });

  it("an inactive store manager sees no area and may do no action", () => {
    for (const a of AREAS) expect(canSee(as("store", "inactive"), a.id), a.id).toBe(false);
    for (const a of ACTIONS) expect(can(as("store", "inactive"), a.key), a.key).toBe(false);
  });

  it("holds no Buying action (it cannot see Buying)", () => {
    for (const a of ACTIONS.filter((x) => x.area === "buying")) expect(can(as("store"), a.key), a.key).toBe(false);
  });

  it("a differently-cased role name is not the store role", () => {
    expect(can({ role: "Store" as UserRole, status: "active" }, "stock.count")).toBe(false);
    expect(canSee({ role: "STORE" as UserRole, status: "active" }, "stock")).toBe(false);
  });

  // EVERYONE_BUT_AUDITOR in access.ts names the intent of demo.reset; the store manager is not the auditor.
  it("may reset the demo data like every other role but the auditor", () => {
    expect(who("demo.reset")).toEqual(USER_ROLES.filter((r) => r !== "auditor").sort());
  });
});

describe("the stock area", () => {
  // S3.1.1: support sees Stock read-only.
  it("is visible to founder, sourcing, qc, finance, warehouse, store, support and auditor", () => {
    expect(sees("stock")).toEqual(["auditor", "finance", "founder", "qc", "sourcing", "store", "support", "warehouse"]);
  });

  it("is hidden from the designer", () => expect(canSee(as("designer"), "stock")).toBe(false));

  it("today, attention and settings are visible to every role", () => {
    for (const area of ["today", "attention", "settings"]) expect(sees(area)).toEqual([...USER_ROLES].sort());
  });
});

describe("new actions exist as the plan lists them", () => {
  it.each(NEW_KEYS)("%s is in the catalogue once, in the stock area", (key) => {
    const found = ACTIONS.filter((a) => a.key === key);
    expect(found).toHaveLength(1);
    expect(found[0].area).toBe("stock");
  });

  it("stock.adjust still exists and is head office only (founder, sourcing, finance)", () => {
    expect(who("stock.adjust")).toEqual(["finance", "founder", "sourcing"]);
  });

  it("only stockLevels.manage, priceList.manage and the two salesReturn keys break the lower-case '<area>.<verb>' key form; every other key keeps it", () => {
    const odd = ACTIONS.filter((a) => !/^[a-z]+\.[a-zA-Z]+$/.test(a.key)).map((a) => a.key);
    expect(odd).toEqual(["stockLevels.manage", "priceList.manage", "salesReturn.manage", "salesReturn.inspect"]);
  });

  it("no key has spaces, dashes, digits, a leading capital or more than one dot", () => {
    for (const a of ACTIONS) expect(a.key, a.key).toMatch(/^[a-z][a-zA-Z]*\.[a-z][a-zA-Z]*$/);
  });
});

describe("matrix: every new action × every role, driven from ROLES and ACTIONS", () => {
  const CASES = NEW_KEYS.flatMap((key) => ROLE_IDS.map((role) => [key, role, NEW_ACTIONS[key].includes(role)] as const));

  it.each(CASES)("%s × %s → %s", (key, role, expected) => {
    expect(can(as(role), key)).toBe(expected);
    expect(can(as(role, "inactive"), key)).toBe(false);
  });

  it("the table above covers every role in ROLES", () => {
    expect([...ROLE_IDS].sort()).toEqual([...USER_ROLES].sort());
  });
});

describe("matrix: plan intent", () => {
  it("the founder holds every new action", () => {
    for (const key of NEW_KEYS) expect(can(as("founder"), key), key).toBe(true);
  });

  it("the auditor holds none of them, though it sees stock", () => {
    expect(canSee(as("auditor"), "stock")).toBe(true);
    for (const key of NEW_KEYS) expect(can(as("auditor"), key), key).toBe(false);
  });

  it("the store manager asks for, receives, resolves and counts stock (8.10, 6.6)", () => {
    for (const key of ["transfer.request", "transfer.receive", "transfer.resolve", "stock.count"]) expect(can(as("store"), key), key).toBe(true);
  });

  it("the store manager does not dispatch, adjust, release or keep masters and levels", () => {
    for (const key of ["transfer.dispatch", "stock.adjust", "stock.release", "location.manage", "style.manage", "stockLevels.manage"]) {
      expect(can(as("store"), key), key).toBe(false);
    }
  });

  it("the warehouse dispatches (9.3); quality releases held stock", () => {
    expect(can(as("warehouse"), "transfer.dispatch")).toBe(true);
    expect(can(as("qc"), "stock.release")).toBe(true);
    expect(can(as("warehouse"), "stock.release")).toBe(false);
  });

  it("the designer holds no stock action", () => {
    for (const a of ACTIONS.filter((x) => x.area === "stock")) expect(can(as("designer"), a.key), a.key).toBe(false);
  });

  it("every role that holds an action can see that action's area", () => {
    for (const a of ACTIONS) for (const r of a.roles) expect(canSee(as(r), a.area), `${r} ${a.key}`).toBe(true);
  });
});
