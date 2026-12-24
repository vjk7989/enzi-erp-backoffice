import { afterEach, describe, expect, it } from "vitest";
import { ACTIONS, APPROVE_ACTION, AREAS, ROLES, applyRight, can, canSee, rightProblem, setOverrideSource, type Right } from "./access";
import { APPROVAL_DOCUMENTS, ApprovalRuleSchema, approvePermission } from "./procurement/approvals";

type Rule = Parameters<typeof rightProblem>[2][number];
const off = (role: Right["role"], kind: Right["kind"], key: string): Right => ({ role, kind, key, allowed: false });
const on = (role: Right["role"], kind: Right["kind"], key: string): Right => ({ role, kind, key, allowed: true });
const use = (rows: readonly Right[]) => setOverrideSource(() => rows);
const rule = (over: Partial<Rule> = {}): Rule => ({ name: "Big orders", document: "po", levels: ["finance"], active: true, ...over });
afterEach(() => setOverrideSource(() => []));

describe("fixed rights against hand-edited rows", () => {
  it("keeps every founder and auditor right when every one is stored the other way round", () => {
    const flipped: Right[] = (["founder", "auditor"] as const).flatMap((role) => [
      ...ACTIONS.map((a) => ({ role, kind: "action" as const, key: a.key, allowed: !(a.roles as readonly string[]).includes(role) })),
      ...AREAS.map((a) => ({ role, kind: "area" as const, key: a.id, allowed: !(a.roles as readonly string[]).includes(role) })),
    ]);
    use(flipped);
    for (const role of ["founder", "auditor"] as const) {
      for (const a of ACTIONS) expect(can({ role }, a.key), `${role} ${a.key}`).toBe((a.roles as readonly string[]).includes(role));
      for (const a of AREAS) expect(canSee({ role }, a.id), `${role} ${a.id}`).toBe((a.roles as readonly string[]).includes(role));
    }
    for (const change of flipped) expect(rightProblem([], change, []), `${change.role} ${change.key}`).toBeTruthy();
  });

  it("lets no other role hold users.manage, and hides Today, Needs attention and Settings from nobody", () => {
    const others = ROLES.map((r) => r.id).filter((r) => r !== "founder");
    use(others.flatMap((r) => [on(r, "action", "users.manage"), off(r, "area", "today"), off(r, "area", "attention"), off(r, "area", "settings")]));
    for (const role of others) {
      expect(can({ role }, "users.manage"), role).toBe(false);
      for (const area of ["today", "attention", "settings"]) expect(canSee({ role }, area), `${role} ${area}`).toBe(true);
    }
    expect(can({ role: "founder" }, "users.manage")).toBe(true);
  });

  it("refuses an unknown role, action or area, and a key of the other kind", () => {
    for (const change of [on("ghost" as never, "action", "po.raise"), on("finance", "action", ""), on("finance", "action", "buying"), on("finance", "area", "po.raise"), on("finance", "area", "Buying")]) {
      expect(rightProblem([], change, []), JSON.stringify(change)).toBeTruthy();
    }
    // The two kinds never stand in for each other when read.
    use([off("sourcing", "area", "po.raise"), off("sourcing", "action", "buying")]);
    expect(can({ role: "sourcing" }, "po.raise")).toBe(true);
    expect(canSee({ role: "sourcing" }, "buying")).toBe(true);
  });

  it("gives a switched-off account nothing, whatever is stored", () => {
    use([on("store", "area", "money"), on("store", "action", "money.post")]);
    expect(can({ role: "store" }, "money.post")).toBe(true);
    expect(can({ role: "store", status: "inactive" }, "money.post")).toBe(false);
    expect(canSee({ role: "store", status: "inactive" }, "money")).toBe(false);
    expect(canSee(undefined, "money")).toBe(false);
  });
});

describe("areas off and on", () => {
  it("off takes every action of that role in the area, and touches no other role or area", () => {
    use(applyRight([], off("support", "area", "selling")));
    for (const a of ACTIONS) {
      const expected = (a.roles as readonly string[]).includes("support") && a.area !== "selling";
      expect(can({ role: "support" }, a.key), a.key).toBe(expected);
    }
    expect(can({ role: "store" }, "customer.manage")).toBe(true);
    expect(canSee({ role: "support" }, "stock")).toBe(true);
  });

  it("needs a new area first, and off again takes the actions granted in it, leaving no rows", () => {
    const grant = on("store", "action", "money.post");
    expect(rightProblem([], grant, [])).toBe("Store manager does not see Money; turn that on first.");
    const seen = applyRight([], on("store", "area", "money"));
    expect(rightProblem(seen, grant, [])).toBeUndefined();
    const both = applyRight(seen, grant);
    expect(both).toHaveLength(2);
    expect(applyRight(both, off("store", "area", "money"))).toEqual([]);
  });

  it("back on makes its actions editable again, and putting them all back leaves no rows", () => {
    let rows = applyRight([], off("warehouse", "area", "buying"));
    rows = applyRight(rows, on("warehouse", "area", "buying"));
    for (const a of ACTIONS.filter((x) => x.area === "buying" && (x.roles as readonly string[]).includes("warehouse"))) {
      const change = on("warehouse", "action", a.key);
      expect(rightProblem(rows, change, []), a.key).toBeUndefined();
      rows = applyRight(rows, change);
    }
    expect(rows).toEqual([]);
  });

  it("refuses hiding Buying from the designer, whose sample approval is fixed", () => {
    expect(rightProblem([], off("designer", "area", "buying"), [])).toBeTruthy();
  });
});

describe("the last holder of an action", () => {
  it("can hand over once another role holds it, and then the other role is the last", () => {
    const shared = applyRight([], on("sourcing", "action", "inspection.reinspect"));
    expect(rightProblem(shared, off("qc", "action", "inspection.reinspect"), [])).toBeUndefined();
    const moved = applyRight(shared, off("qc", "action", "inspection.reinspect"));
    expect(rightProblem(moved, off("sourcing", "action", "inspection.reinspect"), [])).toContain("only role");
    expect(rightProblem(moved, off("sourcing", "area", "making"), [])).toContain("only role");
    use(moved);
    expect(can({ role: "qc" }, "inspection.reinspect")).toBe(false);
    expect(can({ role: "sourcing" }, "inspection.reinspect")).toBe(true);
  });
});

describe("approval rules", () => {
  it("block for every document kind, for a granted role and at any level, but not across actions or roles", () => {
    const change = off("finance", "action", "po.approve");
    expect(rightProblem([], change, [rule({ document: "work-order" })])).toBe("Finance approves in rule Big orders; change the rule first.");
    expect(rightProblem([], change, [rule({ levels: ["founder", "finance"] })])).toContain("Big orders");
    expect(rightProblem([], change, [rule({ active: false }), rule({ name: "Second" })])).toContain("Second");
    expect(rightProblem([], change, [rule({ document: "template" }), rule({ levels: ["founder"] })])).toBeUndefined();
    const granted = applyRight([], on("sourcing", "action", "template.approve"));
    expect(rightProblem(granted, off("sourcing", "action", "template.approve"), [rule({ document: "template", levels: ["sourcing"] })])).toContain("Sourcing approves");
  });

  it("load while switched off after a role lost the right, and are refused while active", () => {
    const stored = { id: "r1", createdAt: "x", updatedAt: "x", document: "po", name: "Big orders", minValueInr: 0, levels: ["finance"], active: false };
    use(applyRight([], off("finance", "action", "po.approve")));
    expect(ApprovalRuleSchema.safeParse(stored).success).toBe(true);
    const active = ApprovalRuleSchema.safeParse({ ...stored, active: true });
    expect(active.error?.issues.map((i) => i.path.join("."))).toEqual(["levels"]);
    // The other checks still apply to a switched-off rule.
    expect(ApprovalRuleSchema.safeParse({ ...stored, levels: [] }).success).toBe(false);
    expect(ApprovalRuleSchema.safeParse({ ...stored, minValueInr: 10, maxValueInr: 9 }).success).toBe(false);
    use([]);
    expect(ApprovalRuleSchema.safeParse({ ...stored, active: true }).success).toBe(true);
  });

  it("ask for one shared action per document kind", () => {
    for (const d of APPROVAL_DOCUMENTS) expect(approvePermission(d)).toBe(APPROVE_ACTION[d]);
    expect(APPROVE_ACTION).toEqual({ po: "po.approve", "work-order": "po.approve", template: "template.approve" });
  });
});
