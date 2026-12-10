import { describe, expect, it } from "vitest";

import { approve, canDecide, currentLevel, reject, requiredLevels, returnForChanges, submit, withdraw, ApprovalRuleSchema, type ApprovalActor, type ApprovalRule, type ApprovalState } from "./approvals";

const rule = (over: Partial<ApprovalRule> = {}): ApprovalRule => ({ id: "r", createdAt: "t", updatedAt: "t", document: "po", name: "r", minValueInr: 0, levels: ["founder"], active: true, ...over });
const who = (role: ApprovalActor["role"], over: Partial<ApprovalActor> = {}): ApprovalActor => ({ id: `u-${role}`, name: role, role, ...over });
const AT = "2026-12-10T10:00:00.000Z";
const state = (levels: ApprovalActor["role"][] = ["founder", "finance"]): ApprovalState => {
  const r = submit(levels, who("sourcing"), AT);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const ok = (r: ReturnType<typeof approve>): ApprovalState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

describe("which levels a document needs", () => {
  const rules = [rule({ id: "a", minValueInr: 200000, levels: ["founder"] }), rule({ id: "b", minValueInr: 1000000, levels: ["founder", "finance"] })];
  it.each([
    [199999, []],
    [200000, ["founder"]],
    [999999, ["founder"]],
    [1000000, ["founder", "finance"]],
  ])("value %i", (valueInr, levels) => expect(requiredLevels(rules, { document: "po", valueInr })).toEqual(levels));
  it("the strictest rule wins, and the first on a tie", () => {
    expect(requiredLevels([rule({ levels: ["finance"] }), rule({ levels: ["founder"] })], { document: "po", valueInr: 5 })).toEqual(["finance"]);
    expect(requiredLevels([rule({ levels: ["finance"] }), rule({ levels: ["sourcing", "founder"] })], { document: "po", valueInr: 5 })).toEqual(["sourcing", "founder"]);
  });
  it("inactive rules and other documents are ignored", () => {
    expect(requiredLevels([rule({ active: false })], { document: "po", valueInr: 5 })).toEqual([]);
    expect(requiredLevels([rule({ document: "template" })], { document: "po", valueInr: 5 })).toEqual([]);
  });
  it("the top value is inclusive", () => {
    const r = [rule({ minValueInr: 10, maxValueInr: 20 })];
    expect(requiredLevels(r, { document: "po", valueInr: 20 })).toHaveLength(1);
    expect(requiredLevels(r, { document: "po", valueInr: 21 })).toEqual([]);
  });
  it("supplier, company and material kind narrow a rule, and an empty list does not", () => {
    const r = [rule({ supplierIds: ["s1"], companyIds: ["co-sg"], materialKinds: ["fabric"] })];
    const s = { document: "po" as const, valueInr: 1, supplierId: "s1", companyId: "co-sg", materialKinds: ["fabric", "trim"] };
    expect(requiredLevels(r, s)).toHaveLength(1);
    expect(requiredLevels(r, { ...s, supplierId: "s2" })).toEqual([]);
    expect(requiredLevels(r, { ...s, companyId: "co-in" })).toEqual([]);
    expect(requiredLevels(r, { ...s, materialKinds: ["trim"] })).toEqual([]);
    expect(requiredLevels(r, { ...s, materialKinds: undefined })).toEqual([]);
    expect(requiredLevels([rule({ supplierIds: [], materialKinds: [] })], { document: "po", valueInr: 1 })).toHaveLength(1);
  });
  it("the schema wants 1 to 3 levels and a sane value range", () => {
    expect(ApprovalRuleSchema.safeParse(rule({ levels: [] })).success).toBe(false);
    expect(ApprovalRuleSchema.safeParse(rule({ levels: ["founder", "finance", "sourcing", "qc"] })).success).toBe(false);
    expect(ApprovalRuleSchema.safeParse(rule({ minValueInr: 10, maxValueInr: 5 })).success).toBe(false);
    expect(ApprovalRuleSchema.safeParse(rule()).success).toBe(true);
  });
  it("a level role must hold the document's approve action, and the error names the role", () => {
    const bad = ApprovalRuleSchema.safeParse(rule({ levels: ["founder", "sourcing"] }));
    expect(bad.success).toBe(false);
    expect(JSON.stringify(bad.error?.issues)).toContain("sourcing");
    expect(ApprovalRuleSchema.safeParse(rule({ levels: ["founder", "finance"] })).success).toBe(true);
    expect(ApprovalRuleSchema.safeParse(rule({ levels: ["finance"], document: "po" })).success).toBe(true);
    expect(ApprovalRuleSchema.safeParse(rule({ levels: ["finance"], document: "work-order" })).success).toBe(true);
    expect(ApprovalRuleSchema.safeParse(rule({ levels: ["finance"], document: "template" })).success).toBe(false);
  });
});

describe("walking the levels", () => {
  it("levels are decided in order: only the current level's role can act", () => {
    const s = state();
    expect(currentLevel(s)).toBe(0);
    expect(approve(s, "po", who("finance"), AT).ok).toBe(false);
    const one = ok(approve(s, "po", who("founder"), AT));
    expect(currentLevel(one)).toBe(1);
    expect(one.outcome).toBe("pending");
    expect(approve(one, "po", who("founder"), AT).ok).toBe(false);
    const two = ok(approve(one, "po", who("finance"), AT));
    expect(two.outcome).toBe("approved");
    expect(currentLevel(two)).toBe(-1);
    expect(two.levels.map((l) => l.status)).toEqual(["approved", "approved"]);
    expect(two.history).toHaveLength(3);
  });
  it("the level's role must also hold the approve permission", () => {
    // sourcing does not hold po.approve, so a sourcing level cannot be decided by sourcing
    const s = state(["sourcing"]);
    expect(canDecide(s, "po", who("sourcing"))).toBe(false);
    expect(approve(s, "po", who("sourcing"), AT).ok).toBe(false);
  });
  it("templates are approved with template.approve: finance cannot, founder can", () => {
    expect(canDecide(state(["finance"]), "template", who("finance"))).toBe(false);
    expect(canDecide(state(["founder"]), "template", who("founder"))).toBe(true);
    expect(canDecide(state(["finance"]), "po", who("finance"))).toBe(true);
  });
  it("a switched-off account or nobody cannot decide", () => {
    expect(canDecide(state(["founder"]), "po", who("founder", { status: "inactive" }))).toBe(false);
    expect(canDecide(state(["founder"]), "po", null)).toBe(false);
  });
  it("submit needs one to three levels", () => {
    expect(submit([], who("sourcing"), AT).ok).toBe(false);
    expect(submit(["founder", "finance", "founder", "finance"], who("sourcing"), AT).ok).toBe(false);
  });
});

describe("reject, return, withdraw", () => {
  it("reject needs a note, and keeps it on the level", () => {
    expect(reject(state(), "po", who("founder"), AT, "  ").ok).toBe(false);
    const s = ok(reject(state(), "po", who("founder"), AT, "Rate too high"));
    expect(s.outcome).toBe("rejected");
    expect(s.levels[0]).toMatchObject({ status: "rejected", note: "Rate too high", by: "founder" });
    expect(approve(s, "po", who("founder"), AT).ok).toBe(false);
  });
  it("only the current level can reject or return", () => {
    expect(reject(state(), "po", who("finance"), AT, "no").ok).toBe(false);
    expect(returnForChanges(state(), "po", who("finance"), AT, "x").ok).toBe(false);
  });
  it("return needs a comment: undefined, empty and blank are refused", () => {
    for (const c of [undefined, "", "   "]) expect(returnForChanges(state(), "po", who("founder"), AT, c as string).ok).toBe(false);
    const s = ok(returnForChanges(state(), "po", who("founder"), AT, " Split it "));
    expect(s.outcome).toBe("returned");
    expect(s.levels[0]).toMatchObject({ status: "returned", note: "Split it" });
    expect(s.history[0].text).toContain("Split it");
  });
  it("only the submitter withdraws, and only while pending", () => {
    expect(withdraw(state(), who("founder"), AT).ok).toBe(false);
    const s = ok(withdraw(state(), who("sourcing"), AT));
    expect(s.outcome).toBe("withdrawn");
    expect(withdraw(s, who("sourcing"), AT).ok).toBe(false);
  });
  it("nothing can be decided once it is finished", () => {
    const done = ok(approve(state(["founder"]), "po", who("founder"), AT));
    expect(approve(done, "po", who("founder"), AT).ok).toBe(false);
    expect(reject(done, "po", who("founder"), AT, "x").ok).toBe(false);
  });
});
