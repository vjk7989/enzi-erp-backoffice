import { describe, expect, it } from "vitest";

import { RequisitionSchema, statusLabel, transitionRequisition, type Actor, type Requisition } from "./requisition";

const user = (role: Actor["role"], id = `u-${role}`): Actor => ({ id, name: role, role });
const ctx = (u: Actor) => ({ user: u, at: "2026-12-10T10:00:00.000Z" });

const req = (over: Partial<Requisition> = {}): Requisition => ({
  id: "r1",
  createdAt: "t",
  updatedAt: "t",
  number: "REQ-000001",
  requestedBy: "u-designer",
  reason: "Autumn drop",
  neededBy: "2026-12-30",
  lines: [{ description: "Jersey", qty: 10, uom: "kg" }],
  status: "draft",
  history: [],
  ...over,
});

describe("requisition schema", () => {
  it("needs a line, a reason, and a positive quantity", () => {
    expect(RequisitionSchema.safeParse(req()).success).toBe(true);
    expect(RequisitionSchema.safeParse(req({ lines: [] })).success).toBe(false);
    expect(RequisitionSchema.safeParse(req({ reason: "  " })).success).toBe(false);
    expect(RequisitionSchema.safeParse(req({ lines: [{ description: "x", qty: 0, uom: "m" }] })).success).toBe(false);
  });
  it("accepts a free-text line and a material line", () => {
    const lines = [
      { description: "Brass buttons, 15 mm", qty: 500, uom: "pcs" as const },
      { materialId: "mat-jer-ember", description: "Single jersey", qty: 1, uom: "kg" as const },
    ];
    expect(RequisitionSchema.safeParse(req({ lines })).success).toBe(true);
  });
});

describe("transitionRequisition", () => {
  it("walks draft → submitted → approved → converted and logs each step", () => {
    const designer = user("designer");
    const a = transitionRequisition(req(), "submitted", ctx(designer));
    expect(a.ok && a.patch.status).toBe("submitted");
    const submitted = req({ status: "submitted", history: a.ok ? a.patch.history : [] });
    const b = transitionRequisition(submitted, "approved", ctx(user("sourcing")));
    expect(b.ok && b.patch.history).toHaveLength(2);
    const c = transitionRequisition(req({ status: "approved" }), "converted", ctx(user("sourcing")), { via: "a quote request" });
    expect(c.ok && c.patch.history[0].text).toContain("a quote request");
  });

  it("refuses jumps and moves out of end states", () => {
    expect(transitionRequisition(req(), "approved", ctx(user("founder"))).ok).toBe(false);
    expect(transitionRequisition(req({ status: "rejected" }), "submitted", ctx(user("founder"))).ok).toBe(false);
    expect(transitionRequisition(req({ status: "converted" }), "withdrawn", ctx(user("founder"))).ok).toBe(false);
    expect(transitionRequisition(req({ status: "approved" }), "withdrawn", ctx(user("founder"))).ok).toBe(false);
  });

  it("reject needs a reason, and keeps it", () => {
    const s = req({ status: "submitted" });
    expect(transitionRequisition(s, "rejected", ctx(user("founder"))).ok).toBe(false);
    expect(transitionRequisition(s, "rejected", ctx(user("founder")), { reason: "   " }).ok).toBe(false);
    const r = transitionRequisition(s, "rejected", ctx(user("founder")), { reason: " Over budget " });
    expect(r.ok && r.patch.rejectionReason).toBe("Over budget");
  });

  it("only the requester or founder submits and withdraws; only buyers approve", () => {
    expect(transitionRequisition(req(), "submitted", ctx(user("designer", "u-other"))).ok).toBe(false);
    expect(transitionRequisition(req(), "submitted", ctx(user("founder"))).ok).toBe(true);
    const s = req({ status: "submitted" });
    expect(transitionRequisition(s, "withdrawn", ctx(user("finance"))).ok).toBe(false);
    expect(transitionRequisition(s, "withdrawn", ctx(user("designer"))).ok).toBe(true);
    expect(transitionRequisition(s, "approved", ctx(user("designer"))).ok).toBe(false);
    expect(transitionRequisition(s, "approved", ctx(user("sourcing"))).ok).toBe(true);
  });

  it("does not add a rejection reason to other transitions", () => {
    const r = transitionRequisition(req({ status: "submitted" }), "approved", ctx(user("founder")));
    expect(r.ok && "rejectionReason" in r.patch).toBe(false);
  });
});

describe("statusLabel", () => {
  it("reads as a sentence-case word", () => {
    expect(statusLabel("quotes-in")).toBe("Quotes in");
    expect(statusLabel("designer-approved")).toBe("Designer approved");
  });
});
