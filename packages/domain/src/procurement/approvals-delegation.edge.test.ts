import { describe, expect, it } from "vitest";

import {
  ApprovalStateSchema,
  DelegationSchema,
  actsFor,
  approve,
  canDecide,
  delegationState,
  reject,
  submit,
  type ApprovalActor,
  type ApprovalState,
  type Delegation,
} from "./approvals";

/* Edge cases for E12.4 (R7, R8, R9): delegation record, acting for someone, and the two money guards. */

const AT = "2027-01-05T10:00:00.000Z";
const TODAY = "2027-01-05";
const NOT_YOURS = "This level is not yours to decide.";
const SENT_IT = "You sent this for approval, so you cannot approve it for someone else.";
const EARLIER = "You already approved an earlier level of this order, so someone else must decide this one.";

const person = (id: string, name: string, role: ApprovalActor["role"], over: Partial<ApprovalActor> = {}): ApprovalActor => ({ id, name, role, status: "active", ...over });
const founder = person("u-founder", "Away Founder", "founder");
const finance = person("u-finance", "Stand-in Finance", "finance");
const finance2 = person("u-finance-2", "Second Finance", "finance");
const sourcing = person("u-sourcing", "Plain Sourcing", "sourcing");
const users = [founder, finance, finance2, sourcing];

const dlg = (over: Partial<Delegation> = {}): Delegation => ({
  id: "d1", createdAt: "t", updatedAt: "t", fromUserId: founder.id, toUserId: finance.id, startDate: "2027-01-04", endDate: "2027-01-10", ...over,
});
const start = (levels: ApprovalActor["role"][], by: ApprovalActor = sourcing): ApprovalState => {
  const r = submit(levels, by, AT);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const acting = (u: ApprovalActor, ds: Delegation[] = [dlg()], today = TODAY, people = users): ApprovalActor => ({ ...u, actsFor: actsFor(u.id, ds, people, today) });
const ok = (r: ReturnType<typeof approve>): ApprovalState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const messages = (over: Record<string, unknown>) => {
  const r = DelegationSchema.safeParse({ ...dlg(), ...over });
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("edge R7: delegation record sentences", () => {
  it("both people empty: the two 'Choose' sentences, not the same-person one", () => {
    const m = messages({ fromUserId: "", toUserId: "" });
    expect(m).toContain("Choose who is away.");
    expect(m).toContain("Choose who approves for them.");
    expect(m).not.toContain("Pick someone else to approve for them.");
  });

  it("an impossible day (2027-02-29, not a leap year) reads as not chosen", () => {
    expect(messages({ startDate: "2027-02-29", endDate: "2027-03-01" })).toEqual(["Choose the first day."]);
    expect(messages({ endDate: "2027-02-29" })).toEqual(["Choose the last day."]);
  });

  it("a bad first day gives no 'last day before first day' sentence on top", () => {
    expect(messages({ startDate: "", endDate: "2027-01-01" })).toEqual(["Choose the first day."]);
  });

  it("the last day one day before the first is refused; the same day is fine", () => {
    expect(messages({ startDate: "2027-01-04", endDate: "2027-01-03" })).toEqual(["The last day cannot be before the first day."]);
    expect(messages({ startDate: "2027-01-04", endDate: "2027-01-04" })).toEqual([]);
  });
});

describe("edge R8: inclusive dates and who counts", () => {
  it("a one-day window: the day before is planned, the day is active, the day after is ended", () => {
    const d = dlg({ startDate: "2027-01-04", endDate: "2027-01-04" });
    expect(delegationState(d, "2027-01-03")).toBe("planned");
    expect(delegationState(d, "2027-01-04")).toBe("active");
    expect(delegationState(d, "2027-01-05")).toBe("ended");
    expect(actsFor(finance.id, [d], users, "2027-01-03")).toEqual([]);
    expect(actsFor(finance.id, [d], users, "2027-01-04")).toEqual([{ role: "founder", name: "Away Founder" }]);
    expect(actsFor(finance.id, [d], users, "2027-01-05")).toEqual([]);
  });

  it("an inactive delegator gives nothing, so the delegate is told the level is not theirs", () => {
    const people = [{ ...founder, status: "inactive" as const }, finance, sourcing];
    const u = acting(finance, [dlg()], TODAY, people);
    expect(u.actsFor).toEqual([]);
    expect(canDecide(start(["founder"]), "po", u)).toBe(false);
    expect(approve(start(["founder"]), "po", u, AT)).toEqual({ ok: false, error: NOT_YOURS });
  });

  it("a template level: acting for the founder works because the founder's role holds template.approve", () => {
    const s = start(["founder"]);
    expect(canDecide(s, "template", finance)).toBe(false);
    const st = ok(approve(s, "template", acting(finance), AT));
    expect(st.levels[0]).toMatchObject({ by: "Stand-in Finance for Away Founder", byId: finance.id });
  });

  it("acting for a role that lacks the document's approve permission does not count (finance has no template.approve)", () => {
    const fromFinance = [dlg({ fromUserId: finance.id, toUserId: sourcing.id })];
    const s = start(["finance"], founder);
    expect(canDecide(s, "po", acting(sourcing, fromFinance))).toBe(true);
    expect(canDecide(s, "template", acting(sourcing, fromFinance))).toBe(false);
    expect(approve(s, "template", acting(sourcing, fromFinance), AT)).toEqual({ ok: false, error: NOT_YOURS });
  });

  it("acting for two people names the one whose role the level needs", () => {
    const both = [dlg({ toUserId: sourcing.id }), dlg({ id: "d2", fromUserId: finance.id, toUserId: sourcing.id })];
    const u = acting(sourcing, both);
    expect(u.actsFor).toHaveLength(2);
    expect(ok(approve(start(["finance"], founder), "po", u, AT)).levels[0].by).toBe("Plain Sourcing for Stand-in Finance");
    expect(ok(approve(start(["founder"], founder), "po", u, AT)).levels[0].by).toBe("Plain Sourcing for Away Founder");
  });

  it("deciding under one's own role while also acting for someone records no 'for' suffix", () => {
    const fromFounder = [dlg({ toUserId: finance.id })];
    const st = ok(approve(start(["finance"]), "po", acting(finance, fromFounder), AT));
    expect(st.levels[0]).toMatchObject({ by: "Stand-in Finance", byId: finance.id });
    expect(st.history[0].text).toBe("Approved at level 1 of 1");
  });

});

describe("edge R9 guard 1: a delegate cannot decide what they sent", () => {
  it("reject returns the first sentence too, and the state is untouched", () => {
    const s = start(["founder"], finance);
    expect(reject(s, "po", acting(finance), AT, "No")).toEqual({ ok: false, error: SENT_IT });
    expect(s.levels[0].status).toBe("pending");
  });

  it("does not stop a submitter deciding a level of their own role", () => {
    const s = start(["finance"], finance);
    const u = acting(finance);
    expect(canDecide(s, "po", u)).toBe(true);
    expect(ok(approve(s, "po", u, AT)).outcome).toBe("approved");
  });
});

describe("edge R9 guard 2: one person, one level of a [founder, finance] round", () => {
  const afterLevel1 = () => ok(approve(start(["founder", "finance"]), "po", acting(finance), AT));

  it("the worked example: level 1 for the founder, then level 2 refused for canDecide, approve and reject", () => {
    const s = afterLevel1();
    const u = acting(finance);
    expect(s.outcome).toBe("pending");
    expect(canDecide(s, "po", u)).toBe(false);
    expect(approve(s, "po", u, AT)).toEqual({ ok: false, error: EARLIER });
    expect(reject(s, "po", u, AT, "No")).toEqual({ ok: false, error: EARLIER });
  });

  it("level 2 waits for another finance user, or for the founder's return", () => {
    const s = afterLevel1();
    expect(canDecide(s, "po", acting(finance2))).toBe(true);
    expect(ok(approve(s, "po", acting(finance2), AT)).outcome).toBe("approved");
  });

  it("also refuses a person who decided level 1 in their own role and then acts for level 2", () => {
    const fromFinance = [dlg({ fromUserId: finance.id, toUserId: founder.id })];
    const s = ok(approve(start(["founder", "finance"]), "po", acting(founder, fromFinance), AT));
    expect(s.levels[0]).toMatchObject({ by: "Away Founder", byId: founder.id });
    expect(canDecide(s, "po", acting(founder, fromFinance))).toBe(false);
    expect(approve(s, "po", acting(founder, fromFinance), AT)).toEqual({ ok: false, error: EARLIER });
  });

  it("an empty actsFor list does not block an ordinary two-person round", () => {
    const s = ok(approve(start(["founder", "finance"]), "po", { ...founder, actsFor: [] }, AT));
    expect(canDecide(s, "po", { ...finance, actsFor: [] })).toBe(true);
  });
});

describe("edge AC5: no actsFor = the old behaviour", () => {
  it("an old round without byId still parses, and the next level decides as before with no suffix", () => {
    const old = {
      levels: [
        { role: "founder", status: "approved", by: "Away Founder", at: AT },
        { role: "finance", status: "pending" },
      ],
      outcome: "pending",
      submittedBy: sourcing.id,
      submittedAt: AT,
      revision: 0,
      history: [],
    };
    const parsed = ApprovalStateSchema.safeParse({ ...start(["founder", "finance"]), ...old });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const st = ok(approve(parsed.data, "po", finance, AT));
    expect(st.levels[0]).toEqual(old.levels[0]);
    expect(st.levels[1]).toMatchObject({ by: "Stand-in Finance", byId: finance.id });
    expect(st.history[0].text).toBe("Approved at level 2 of 2");
  });

  it("without actsFor, a non-level role gets the plain sentence even when it sent the order", () => {
    expect(approve(start(["founder"], finance), "po", finance, AT)).toEqual({ ok: false, error: NOT_YOURS });
  });
});
