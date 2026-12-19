import { describe, expect, it } from "vitest";

import { DelegationSchema, actsFor, approve, canDecide, delegationState, reject, submit, type ApprovalActor, type ApprovalState, type Delegation } from "./approvals";

const AT = "2027-01-05T10:00:00.000Z";
const person = (id: string, role: ApprovalActor["role"], over: Partial<ApprovalActor> = {}): ApprovalActor => ({ id, name: `${id}-name`, role, ...over });
const founder = person("f1", "founder");
const finance = person("fin1", "finance");
const sourcing = person("src1", "sourcing");
const users = [founder, finance, sourcing];
const dlg = (over: Partial<Delegation> = {}): Delegation => ({ id: "d", createdAt: "t", updatedAt: "t", fromUserId: "f1", toUserId: "fin1", startDate: "2027-01-04", endDate: "2027-01-10", ...over });
const start = (levels: ApprovalActor["role"][], by: ApprovalActor = sourcing): ApprovalState => {
  const r = submit(levels, by, AT);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const withActs = (u: ApprovalActor, today: string, ds = [dlg()]): ApprovalActor => ({ ...u, actsFor: actsFor(u.id, ds, users, today) });

describe("delegation record", () => {
  const issues = (over: Record<string, unknown>) => {
    const r = DelegationSchema.safeParse({ ...dlg(), ...over });
    return r.success ? [] : r.error.issues.map((i) => i.message);
  };
  it("accepts a good record, and a one-day window", () => {
    expect(issues({})).toEqual([]);
    expect(issues({ endDate: "2027-01-04" })).toEqual([]);
  });
  it.each([
    [{ fromUserId: "" }, "Choose who is away."],
    [{ toUserId: "" }, "Choose who approves for them."],
    [{ startDate: "" }, "Choose the first day."],
    [{ endDate: "" }, "Choose the last day."],
    [{ toUserId: "f1" }, "Pick someone else to approve for them."],
    [{ endDate: "2027-01-03" }, "The last day cannot be before the first day."],
  ])("%j says %s", (over, msg) => expect(issues(over)).toContain(msg));
});

describe("delegationState and actsFor", () => {
  it.each([
    ["2027-01-03", "planned"],
    ["2027-01-04", "active"],
    ["2027-01-10", "active"],
    ["2027-01-11", "ended"],
  ])("on %s it is %s", (today, state) => {
    expect(delegationState(dlg(), today)).toBe(state);
    expect(actsFor("fin1", [dlg()], users, today)).toHaveLength(state === "active" ? 1 : 0);
  });
  it("returns the delegator's role and name, and only for the delegate", () => {
    expect(actsFor("fin1", [dlg()], users, "2027-01-05")).toEqual([{ role: "founder", name: "f1-name" }]);
    expect(actsFor("src1", [dlg()], users, "2027-01-05")).toEqual([]);
  });
  it("an inactive delegator gives nothing", () => {
    expect(actsFor("fin1", [dlg()], [{ ...founder, status: "inactive" }, finance], "2027-01-05")).toEqual([]);
  });
});

describe("deciding for someone", () => {
  it("follows the dates", () => {
    const s = start(["founder"]);
    expect(canDecide(s, "po", withActs(finance, "2027-01-03"))).toBe(false);
    expect(canDecide(s, "po", withActs(finance, "2027-01-04"))).toBe(true);
    expect(canDecide(s, "po", withActs(finance, "2027-01-10"))).toBe(true);
    expect(canDecide(s, "po", withActs(finance, "2027-01-11"))).toBe(false);
    expect(canDecide(s, "po", withActs(sourcing, "2027-01-05"))).toBe(false);
    expect(canDecide(s, "po", withActs(founder, "2027-01-05"))).toBe(true);
  });
  it("records by, byId and the history suffix", () => {
    const r = approve(start(["founder"]), "po", withActs(finance, "2027-01-05"), AT);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.levels[0]).toMatchObject({ by: "fin1-name for f1-name", byId: "fin1", status: "approved" });
    expect(r.state.history[0].text).toBe("Approved at level 1 of 1 for f1-name");
    expect(r.state.history[0].by).toBe("fin1-name");
  });
  it("sets byId on an ordinary decision, without a suffix", () => {
    const r = approve(start(["founder"]), "po", founder, AT);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.levels[0]).toMatchObject({ by: "f1-name", byId: "f1" });
    expect(r.state.history[0].text).toBe("Approved at level 1 of 1");
  });
  it("reject follows the same suffix", () => {
    const r = reject(start(["founder"]), "po", withActs(finance, "2027-01-05"), AT, "No");
    if (!r.ok) throw new Error(r.error);
    expect(r.state.history[0].text).toBe("Rejected: No for f1-name");
  });
  it("a delegate who sent it cannot decide it", () => {
    const s = start(["founder"], finance);
    const u = withActs(finance, "2027-01-05");
    expect(canDecide(s, "po", u)).toBe(false);
    const r = approve(s, "po", u, AT);
    expect(r).toEqual({ ok: false, error: "You sent this for approval, so you cannot approve it for someone else." });
  });
  it("one person decides one level of a round", () => {
    const s0 = start(["founder", "finance"]);
    const u = withActs(finance, "2027-01-05");
    const r1 = approve(s0, "po", u, AT);
    if (!r1.ok) throw new Error(r1.error);
    expect(canDecide(r1.state, "po", u)).toBe(false);
    expect(approve(r1.state, "po", u, AT)).toEqual({ ok: false, error: "You already approved an earlier level of this order, so someone else must decide this one." });
    expect(canDecide(r1.state, "po", withActs(person("fin2", "finance"), "2027-01-05"))).toBe(true);
  });
  it("a role the document's permission does not cover is not delegated", () => {
    const s = start(["founder"]);
    const d = dlg({ fromUserId: "src1", toUserId: "fin1" });
    expect(canDecide(s, "po", withActs(finance, "2027-01-05", [d]))).toBe(false);
  });
});
