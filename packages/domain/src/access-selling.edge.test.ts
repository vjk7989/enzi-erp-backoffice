// S3.1.1 edges: the support role, the Selling area and the ten Selling actions (plan S3.1.1, ADR-030 + addenda, ADR-034 d8).
import { afterEach, describe, expect, it } from "vitest";
import { ACTIONS, AREAS, ROLES, applyRight, can, canSee, rightProblem, roleChangeProblem, setOverrideSource, type Right } from "./access";
import { USER_ROLES, type UserRole } from "./masters";

const as = (role: UserRole, status: "active" | "inactive" = "active") => ({ role, status });
const who = (action: string) => USER_ROLES.filter((r) => can(as(r), action)).sort();
const sees = (area: string) => USER_ROLES.filter((r) => canSee(as(r), area)).sort();

// AC 3, written out from the spec, not read back from access.ts.
const SELLING_ACTIONS: Record<string, UserRole[]> = {
  "order.create": ["founder", "support"],
  "order.change": ["founder", "support"],
  "order.fulfil": ["founder", "warehouse"],
  "shipment.update": ["founder", "warehouse", "support"],
  "customer.manage": ["founder", "support", "store"],
  "salesReturn.manage": ["founder", "support"],
  "salesReturn.inspect": ["founder", "warehouse", "store"],
  "pos.sell": ["founder", "store"],
  "till.review": ["founder", "finance"],
  // S-G.1 (wave G): promotions are founder-only; customer cases go to support too.
  "promotion.manage": ["founder"],
  "case.manage": ["founder", "support"],
};
const KEYS = Object.keys(SELLING_ACTIONS);

describe("the support role (AC 1)", () => {
  it("exists once, labelled 'Customer service', with a description", () => {
    const support = ROLES.filter((r) => r.id === "support");
    expect(support).toHaveLength(1);
    expect(support[0].label).toBe("Customer service");
    expect(support[0].description.trim()).not.toBe("");
  });

  it("is a USER_ROLES member and there are 10 roles", () => {
    expect(USER_ROLES).toContain("support");
    expect(USER_ROLES).toHaveLength(10);
    expect(ROLES).toHaveLength(10);
  });

  it("sees exactly today, attention, stock, selling and settings (AC 2)", () => {
    expect(AREAS.filter((a) => canSee(as("support"), a.id)).map((a) => a.id).sort()).toEqual(["attention", "selling", "settings", "stock", "today"]);
  });

  it.each(["buying", "warehouse", "making", "money", "reports"])("does not see %s", (area) => {
    expect(canSee(as("support"), area)).toBe(false);
  });

  it("is denied every Buying action", () => {
    const buying = ACTIONS.filter((a) => a.area === "buying");
    expect(buying.length).toBeGreaterThan(0);
    for (const a of buying) expect(can(as("support"), a.key), a.key).toBe(false);
  });

  it("is denied every Stock action (stock is read-only for support)", () => {
    const stock = ACTIONS.filter((a) => a.area === "stock");
    expect(stock.length).toBeGreaterThan(0);
    for (const a of stock) expect(can(as("support"), a.key), a.key).toBe(false);
  });

  it("holds exactly its Selling actions plus demo.reset", () => {
    const held = ACTIONS.filter((a) => can(as("support"), a.key)).map((a) => a.key).sort();
    expect(held).toEqual(["case.manage", "customer.manage", "demo.reset", "order.change", "order.create", "salesReturn.manage", "shipment.update"]);
  });

  it("an inactive support user sees no area and may do no action", () => {
    for (const a of AREAS) expect(canSee(as("support", "inactive"), a.id), a.id).toBe(false);
    for (const a of ACTIONS) expect(can(as("support", "inactive"), a.key), a.key).toBe(false);
  });

  it("a differently-cased role name is not support", () => {
    expect(can({ role: "Support" as UserRole, status: "active" }, "order.create")).toBe(false);
    expect(canSee({ role: "SUPPORT" as UserRole, status: "active" }, "selling")).toBe(false);
  });

  it("no user and a null user see nothing", () => {
    expect(canSee(null, "selling")).toBe(false);
    expect(canSee(undefined, "selling")).toBe(false);
    expect(can(null, "order.create")).toBe(false);
  });

  it("a role change to support is allowed (it is one of the roles)", () => {
    const accounts = [
      { id: "a", role: "founder" as const, status: "active" as const },
      { id: "b", role: "sourcing" as const, status: "active" as const },
    ];
    expect(roleChangeProblem(accounts, "b", "support")).toBeUndefined();
    expect(roleChangeProblem(accounts, "a", "support")).toBe("At least one active founder has to stay.");
  });
});

describe("the selling area (AC 2)", () => {
  it("is visible to founder, finance, warehouse, store, support and auditor", () => {
    expect(sees("selling")).toEqual(["auditor", "finance", "founder", "store", "support", "warehouse"]);
  });

  it.each(["sourcing", "designer", "qc"] as const)("is hidden from %s", (role) => {
    expect(canSee(as(role), "selling")).toBe(false);
  });

  it("today, attention and settings are visible to every role, support included", () => {
    for (const area of ["today", "attention", "settings"]) expect(sees(area)).toEqual([...USER_ROLES].sort());
  });

  it("store and warehouse gain Selling without losing their other areas", () => {
    expect(AREAS.filter((a) => canSee(as("warehouse"), a.id)).map((a) => a.id).sort()).toEqual(
      ["attention", "buying", "selling", "settings", "stock", "today", "warehouse"],
    );
    expect(canSee(as("store"), "buying")).toBe(false);
  });

  it("an inactive person of every Selling role does not see Selling", () => {
    for (const r of ["founder", "finance", "warehouse", "store", "support", "auditor"] as const) {
      expect(canSee(as(r, "inactive"), "selling"), r).toBe(false);
    }
  });
});

describe("the eleven Selling actions (AC 3, S-G.1)", () => {
  it("there are exactly eleven selling-area actions with these keys", () => {
    expect(ACTIONS.filter((a) => a.area === "selling").map((a) => a.key).sort()).toEqual([...KEYS].sort());
  });

  it.each(KEYS)("%s is in the catalogue once, in the selling area, with a label and description", (key) => {
    const found = ACTIONS.filter((a) => a.key === key);
    expect(found).toHaveLength(1);
    expect(found[0].area).toBe("selling");
    expect(found[0].label.trim()).not.toBe("");
    expect(found[0].description.trim()).not.toBe("");
  });

  it.each(KEYS)("%s goes to exactly the spec's roles", (key) => {
    expect(who(key)).toEqual([...SELLING_ACTIONS[key]].sort());
  });

  it("the auditor holds none of them", () => {
    for (const key of KEYS) expect(can(as("auditor"), key), key).toBe(false);
  });

  it("sourcing, designer and qc (who cannot see Selling) hold none of them", () => {
    for (const r of ["sourcing", "designer", "qc"] as const) for (const key of KEYS) expect(can(as(r), key), `${r} ${key}`).toBe(false);
  });

  it("every role that holds a Selling action can see Selling", () => {
    for (const key of KEYS) for (const r of who(key)) expect(canSee(as(r), "selling"), `${r} ${key}`).toBe(true);
  });

  it("near-miss keys are unknown and say no", () => {
    for (const k of ["order", "order.", ".create", "Order.create", "order.Create", "order.create ", "salesreturn.manage", "order.fulfill", "pos.sale"]) {
      expect(can(as("founder"), k), k).toBe(false);
    }
  });
});

describe("matrix: every Selling action × every role", () => {
  const CASES = KEYS.flatMap((key) => ROLES.map((r) => [key, r.id, SELLING_ACTIONS[key].includes(r.id)] as const));

  it.each(CASES)("%s × %s → %s", (key, role, expected) => {
    expect(can(as(role), key)).toBe(expected);
    expect(can(as(role, "inactive"), key)).toBe(false);
  });
});

describe("the auditor stays read-only everywhere", () => {
  // attention.seeAll and audit.view are read-only view rights (ADR-030 addendum, S-G.1); they change nothing.
  it("holds no action that changes anything (only the read-only attention.seeAll and audit.view)", () => {
    expect(ACTIONS.filter((a) => can(as("auditor"), a.key)).map((a) => a.key).sort()).toEqual(["attention.seeAll", "audit.view"]);
  });
});

describe("demo.reset (ADR-034 d8)", () => {
  it("is every working role, support included, not the auditor", () => {
    expect(who("demo.reset")).toEqual(USER_ROLES.filter((r) => r !== "auditor").sort());
    expect(can(as("support"), "demo.reset")).toBe(true);
  });
});

describe("a stored difference for the removed right loyalty.manage (E38.7)", () => {
  const old: Right = { role: "store", kind: "action", key: "loyalty.manage", allowed: true };
  const count: Right = { role: "store", kind: "action", key: "stock.count", allowed: false };
  afterEach(() => setOverrideSource(() => []));

  it("gives nobody anything, and the differences stored beside it still apply", () => {
    expect(can(as("store"), "stock.count")).toBe(true);
    setOverrideSource(() => [old, count]);
    for (const r of USER_ROLES) expect(can(as(r), "loyalty.manage"), r).toBe(false);
    expect(can(as("store"), "stock.count")).toBe(false);
    expect(can(as("store"), "customer.manage")).toBe(true);
  });

  it("does not stop another change, but cannot be changed itself", () => {
    expect(rightProblem([old], count, [])).toBeUndefined();
    expect(applyRight([old], count)).toContainEqual(count);
    expect(rightProblem([old], { ...old, allowed: false }, [])).toBe("That right does not exist.");
  });
});
