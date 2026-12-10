// S1.20.4c edge: a user who holds BOTH sample slot keys. The matrix never grants that (see access-matrix.edge.test.ts),
// so the founder is given sample.approveDesigner here through a mocked can(); each slot must still be judged on its own.
import { describe, expect, it, vi } from "vitest";

vi.mock("../access", async (orig) => {
  const real = await orig<typeof import("../access")>();
  return {
    ...real,
    can: (user: Parameters<typeof real.can>[0], action: string) =>
      (action === "sample.approveDesigner" && user?.role === "founder" && user.status !== "inactive") || real.can(user, action),
  };
});

import type { Actor } from "./requisition";
import { approveSample, awaitingSlot, canActOnSlot, type Sample } from "./sample";

const AT = "2026-12-10T10:00:00.000Z";
const both: Actor = { id: "u-f", name: "Sujith", role: "founder" };
const ctx = { user: both, at: AT };
const sample = (over: Partial<Sample> = {}): Sample => ({
  id: "s1",
  createdAt: "t",
  updatedAt: "t",
  number: "SMP-000001",
  materialId: "mat-1",
  supplierId: "sup-1",
  round: 1,
  requestedAt: AT,
  status: "received",
  approvals: {},
  history: [],
  ...over,
});

describe("holding both slot keys", () => {
  it("each slot asks its own key", () => {
    expect(canActOnSlot(both, "designer")).toBe(true);
    expect(canActOnSlot(both, "founder")).toBe(true);
  });

  it("on a received sample only the designer slot can be approved; the founder slot waits", () => {
    expect(approveSample(sample(), "founder", ctx)).toEqual({ ok: false, error: "The designer has to approve first." });
    const r = approveSample(sample(), "designer", ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.status).toBe("designer-approved");
    expect(r.patch.approvals?.designer).toBeDefined();
    expect(r.patch.approvals?.founder).toBeUndefined();
  });

  it("one approval never fills both slots; the founder step is a second, separate call", () => {
    const step1 = approveSample(sample(), "designer", ctx);
    if (!step1.ok) throw new Error(step1.error);
    const after = sample({ ...step1.patch });
    expect(awaitingSlot(after)).toBe("founder");
    expect(approveSample(after, "designer", ctx).ok).toBe(false);
    const step2 = approveSample(after, "founder", ctx);
    expect(step2.ok).toBe(true);
    if (step2.ok) expect(step2.patch.status).toBe("approved");
  });
});
