import { describe, expect, it } from "vitest";

import { approveSample, awaitingSlot, canActOnSlot, markSampleReceived, newSampleRound, rejectSample, SampleSchema, type Sample } from "./sample";
import type { Actor } from "./requisition";

const user = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const ctx = (role: Actor["role"]) => ({ user: user(role), at: "2026-12-10T10:00:00.000Z" });

const sample = (over: Partial<Sample> = {}): Sample => ({
  id: "s1",
  createdAt: "t",
  updatedAt: "t",
  number: "SMP-000001",
  materialId: "mat-jer-ember",
  supplierId: "sup-shree",
  round: 1,
  requestedAt: "2026-12-01",
  status: "received",
  approvals: {},
  history: [],
  ...over,
});

const merge = (s: Sample, r: { ok: boolean; patch?: Partial<Sample> }) => ({ ...s, ...(r.ok ? r.patch : {}) }) as Sample;

describe("two-slot approval", () => {
  it("needs the designer and then the founder before it is approved", () => {
    let s = sample();
    expect(awaitingSlot(s)).toBe("designer");
    const d = approveSample(s, "designer", ctx("designer"), "Hand feel is right");
    expect(d.ok).toBe(true);
    s = merge(s, d);
    expect(s.status).toBe("designer-approved");
    expect(s.approvals.designer?.note).toBe("Hand feel is right");
    expect(awaitingSlot(s)).toBe("founder");
    const f = approveSample(s, "founder", ctx("founder"));
    s = merge(s, f);
    expect(s.status).toBe("approved");
    expect(s.approvals.designer && s.approvals.founder).toBeTruthy();
    expect(awaitingSlot(s)).toBeNull();
  });

  it("each person acts only in their own slot", () => {
    expect(canActOnSlot(user("designer"), "designer")).toBe(true);
    expect(canActOnSlot(user("designer"), "founder")).toBe(false);
    expect(canActOnSlot(user("founder"), "designer")).toBe(false);
    expect(canActOnSlot(user("sourcing"), "founder")).toBe(false);
    expect(approveSample(sample(), "designer", ctx("founder")).ok).toBe(false);
    expect(approveSample(sample({ status: "designer-approved" }), "founder", ctx("designer")).ok).toBe(false);
    expect(approveSample(sample(), "designer", ctx("sourcing")).ok).toBe(false);
  });

  it("the founder cannot go first, and nobody approves twice", () => {
    const early = approveSample(sample(), "founder", ctx("founder"));
    expect(early.ok).toBe(false);
    expect(!early.ok && early.error).toMatch(/designer has to approve first/);
    expect(approveSample(sample({ status: "designer-approved" }), "designer", ctx("designer")).ok).toBe(false);
    expect(approveSample(sample({ status: "approved" }), "founder", ctx("founder")).ok).toBe(false);
    expect(approveSample(sample({ status: "requested" }), "designer", ctx("designer")).ok).toBe(false);
  });

  it("reject needs a reason and works from either slot", () => {
    expect(rejectSample(sample(), "designer", "  ", ctx("designer")).ok).toBe(false);
    const d = rejectSample(sample(), "designer", "Shade is off", ctx("designer"));
    expect(d.ok && d.patch.rejection).toMatchObject({ slot: "designer", reason: "Shade is off" });
    const f = rejectSample(sample({ status: "designer-approved" }), "founder", "Too stiff", ctx("founder"));
    expect(f.ok && f.patch.status).toBe("rejected");
    expect(rejectSample(sample(), "designer", "x", ctx("founder")).ok).toBe(false);
  });
});

describe("received and new round", () => {
  it("only sourcing or the founder mark a requested sample received", () => {
    expect(markSampleReceived(sample({ status: "requested" }), ctx("designer")).ok).toBe(false);
    expect(markSampleReceived(sample({ status: "requested" }), ctx("sourcing")).ok).toBe(true);
    expect(markSampleReceived(sample(), ctx("sourcing")).ok).toBe(false);
  });

  it("a rejected sample starts round 2 with the next number", () => {
    const r = newSampleRound(sample({ status: "rejected" }), ctx("sourcing"), ["SMP-000001", "SMP-000007"]);
    expect(r.ok && r.patch).toMatchObject({ number: "SMP-000008", round: 2, previousSampleId: "s1", status: "requested", approvals: {} });
    expect(newSampleRound(sample(), ctx("sourcing"), []).ok).toBe(false);
    expect(newSampleRound(sample({ status: "rejected" }), ctx("designer"), []).ok).toBe(false);
  });
});

describe("schema", () => {
  it("accepts a sample and refuses round 0", () => {
    expect(SampleSchema.safeParse(sample()).success).toBe(true);
    expect(SampleSchema.safeParse(sample({ round: 0 })).success).toBe(false);
  });
});
