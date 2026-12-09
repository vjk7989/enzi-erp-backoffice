import { describe, expect, it } from "vitest";

import type { Actor } from "./requisition";
import {
  SampleSchema,
  approveSample,
  awaitingSlot,
  canActOnSlot,
  markSampleReceived,
  newSampleRound,
  rejectSample,
  type Sample,
  type SampleSlot,
} from "./sample";

const user = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: `Name ${role}`, role });
const AT = "2026-12-10T10:00:00.000Z";
const ctx = (u: Actor) => ({ user: u, at: AT });
const designer = user("designer");
const founder = user("founder");
const NON_APPROVERS = ["sourcing", "qc", "finance", "warehouse"] as const;

const sample = (over: Partial<Sample> = {}): Sample => ({
  id: "s1",
  createdAt: "t",
  updatedAt: "t",
  number: "SMP-000001",
  materialId: "mat-jer-ember",
  supplierId: "sup-shree",
  round: 1,
  requestedAt: AT,
  status: "received",
  approvals: {},
  history: [],
  ...over,
});

const designerOk = { by: "Name designer", at: AT };

describe("each approver acts on their own slot only (discovery 2.6: designer AND founder)", () => {
  it("the designer approves the designer slot only, and the founder slot stays empty", () => {
    const r = approveSample(sample(), "designer", ctx(designer));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.status).toBe("designer-approved");
    expect(r.patch.approvals?.designer).toMatchObject({ by: designer.name, at: AT });
    expect(r.patch.approvals?.founder).toBeUndefined();
  });

  it("the designer cannot approve or reject the founder slot", () => {
    const s = sample({ status: "designer-approved", approvals: { designer: designerOk } });
    expect(approveSample(s, "founder", ctx(designer)).ok).toBe(false);
    expect(rejectSample(s, "founder", "Too thin", ctx(designer)).ok).toBe(false);
  });

  it("the founder cannot approve or reject the designer slot", () => {
    expect(approveSample(sample(), "designer", ctx(founder)).ok).toBe(false);
    expect(rejectSample(sample(), "designer", "Too thin", ctx(founder)).ok).toBe(false);
  });

  it("only the founder's approval makes it approved, and both approvals are then present", () => {
    const s = sample({ status: "designer-approved", approvals: { designer: designerOk } });
    const r = approveSample(s, "founder", ctx(founder));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.status).toBe("approved");
    expect(r.patch.approvals?.designer).toEqual(designerOk);
    expect(r.patch.approvals?.founder).toMatchObject({ by: founder.name });
  });

  it.each(NON_APPROVERS)("%s cannot approve or reject either slot", (role) => {
    const u = user(role);
    const slots: [Sample, SampleSlot][] = [
      [sample(), "designer"],
      [sample({ status: "designer-approved", approvals: { designer: designerOk } }), "founder"],
    ];
    for (const [s, slot] of slots) {
      expect(approveSample(s, slot, ctx(u)).ok).toBe(false);
      expect(rejectSample(s, slot, "Bad", ctx(u)).ok).toBe(false);
      expect(canActOnSlot(u, slot)).toBe(false);
    }
  });
});

describe("order: designer first, then founder (as implemented)", () => {
  it("the founder cannot approve before the designer", () => {
    const r = approveSample(sample(), "founder", ctx(founder));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/designer has to approve first/);
  });

  it("the founder cannot reject before the designer has acted", () => {
    expect(rejectSample(sample(), "founder", "Wrong shade", ctx(founder)).ok).toBe(false);
  });

  it("a requested sample (not yet here) cannot be approved by anyone", () => {
    const s = sample({ status: "requested" });
    expect(awaitingSlot(s)).toBeNull();
    expect(approveSample(s, "designer", ctx(designer)).ok).toBe(false);
    expect(approveSample(s, "founder", ctx(founder)).ok).toBe(false);
  });
});

describe("approving twice", () => {
  it("the designer cannot approve again once designer-approved", () => {
    const s = sample({ status: "designer-approved", approvals: { designer: designerOk } });
    expect(approveSample(s, "designer", ctx(designer)).ok).toBe(false);
  });

  it("the founder cannot approve an approved sample again", () => {
    const s = sample({ status: "approved", approvals: { designer: designerOk, founder: { by: "F", at: AT } } });
    expect(approveSample(s, "founder", ctx(founder)).ok).toBe(false);
    expect(rejectSample(s, "founder", "Changed my mind", ctx(founder)).ok).toBe(false);
  });
});

describe("reject", () => {
  it.each(["", " ", "\n\t "])("needs a reason; %j is refused", (reason) => {
    expect(rejectSample(sample(), "designer", reason, ctx(designer)).ok).toBe(false);
  });

  it("stores the trimmed reason and the slot that rejected", () => {
    const r = rejectSample(sample(), "designer", "  Too thin  ", ctx(designer));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.status).toBe("rejected");
    expect(r.patch.rejection).toEqual({ slot: "designer", by: designer.name, at: AT, reason: "Too thin" });
    expect(r.patch.history?.at(-1)?.text).toContain("Too thin");
  });

  it("the founder can reject at the founder step", () => {
    const s = sample({ status: "designer-approved", approvals: { designer: designerOk } });
    const r = rejectSample(s, "founder", "Hand feel", ctx(founder));
    expect(r.ok && r.patch.rejection?.slot).toBe("founder");
  });

  it("a rejected sample cannot be approved or rejected again by either slot", () => {
    const s = sample({ status: "rejected", rejection: { slot: "designer", by: "D", at: AT, reason: "x" } });
    expect(awaitingSlot(s)).toBeNull();
    expect(approveSample(s, "designer", ctx(designer)).ok).toBe(false);
    expect(approveSample(s, "founder", ctx(founder)).ok).toBe(false);
    expect(rejectSample(s, "designer", "again", ctx(designer)).ok).toBe(false);
  });
});

describe("approval note", () => {
  it("is trimmed, and a whitespace note is left out", () => {
    const a = approveSample(sample(), "designer", ctx(designer), "  Good hand  ");
    expect(a.ok && a.patch.approvals?.designer?.note).toBe("Good hand");
    const b = approveSample(sample(), "designer", ctx(designer), "   ");
    expect(b.ok && b.patch.approvals?.designer && "note" in b.patch.approvals.designer).toBe(false);
  });
});

describe("received", () => {
  it("cannot be marked received twice", () => {
    expect(markSampleReceived(sample({ status: "received" }), ctx(founder)).ok).toBe(false);
  });
  it("a designer cannot mark it received", () => {
    expect(markSampleReceived(sample({ status: "requested" }), ctx(designer)).ok).toBe(false);
  });
});

describe("new round after a rejection", () => {
  const rejected = sample({
    id: "s-r3",
    number: "SMP-000010",
    round: 3,
    status: "rejected",
    approvals: { designer: designerOk },
    rejection: { slot: "founder", by: "F", at: AT, reason: "Shade off" },
    note: "Old note",
    history: [{ at: AT, by: "X", text: "Old." }],
  });

  it("links to the previous sample, increments the round and takes the next number", () => {
    const r = newSampleRound(rejected, ctx(user("sourcing")), ["SMP-000010", "SMP-000011"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch).toMatchObject({
      round: 4,
      previousSampleId: "s-r3",
      number: "SMP-000012",
      status: "requested",
      materialId: rejected.materialId,
      supplierId: rejected.supplierId,
      approvals: {},
    });
    expect(r.patch.rejection).toBeUndefined();
    expect(r.patch.history).toHaveLength(1);
    expect(r.patch.history[0].text).toMatch(/round 4/);
  });

  it("the new round is a valid sample", () => {
    const r = newSampleRound(rejected, ctx(founder), []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(SampleSchema.safeParse({ ...r.patch, id: "n", createdAt: AT, updatedAt: AT }).success).toBe(true);
  });

  it.each(["requested", "received", "designer-approved", "approved"] as const)("is refused from a %s sample", (status) => {
    expect(newSampleRound(sample({ status }), ctx(founder), []).ok).toBe(false);
  });

  it("a designer cannot start a new round", () => {
    expect(newSampleRound(rejected, ctx(designer), []).ok).toBe(false);
  });
});

describe("schema", () => {
  it.each([0, -1, 1.5])("refuses round %s", (round) => {
    expect(SampleSchema.safeParse(sample({ round })).success).toBe(false);
  });
  it("refuses an unknown status and an unknown rejection slot", () => {
    expect(SampleSchema.safeParse({ ...sample(), status: "pending" }).success).toBe(false);
    expect(SampleSchema.safeParse({ ...sample(), rejection: { slot: "qc", by: "x", at: AT, reason: "x" } }).success).toBe(false);
  });
});
