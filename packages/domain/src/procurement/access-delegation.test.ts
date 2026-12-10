import { describe, expect, it } from "vitest";

import { awardRfq, cancelRfq, recordQuote, sendRfq, type Rfq } from "./quote-request";
import { transitionRequisition, type Actor, type Requisition } from "./requisition";
import { approveSample, canActOnSlot, markSampleReceived, newSampleRound, rejectSample, type Sample } from "./sample";

const who = (role: Actor["role"], extra: Partial<Actor> & { status?: "active" | "inactive" } = {}): Actor => ({ id: `u-${role}`, name: role, role, ...extra });
const ctx = (user: Actor) => ({ user, at: "2026-12-10T10:00:00.000Z" });

const req = (over: Partial<Requisition> = {}): Requisition =>
  ({ id: "r1", createdAt: "t", updatedAt: "t", number: "REQ-1", requestedBy: "u-designer", reason: "x", neededBy: "2026-12-30", lines: [{ description: "x", qty: 1, uom: "m" }], status: "draft", history: [], ...over }) as Requisition;
const rfq = (over: Partial<Rfq> = {}): Rfq =>
  ({ id: "q1", createdAt: "t", updatedAt: "t", number: "RFQ-1", title: "t", dueDate: "2026-12-20", supplierIds: ["a"], lines: [{ id: "l1", description: "x", qty: 1, uom: "m" }], quotes: [{ supplierId: "a", receivedAt: "2026-12-09", currency: "INR", fxToInr: 1, leadTimeDays: 1, validUntil: "2027-01-01", rates: { l1: 1 } }], status: "quotes-in", history: [], ...over }) as Rfq;
const sample = (over: Partial<Sample> = {}): Sample =>
  ({ id: "s1", createdAt: "t", updatedAt: "t", number: "SMP-1", materialId: "m", supplierId: "s", round: 1, requestedAt: "2026-12-01", status: "received", approvals: {}, history: [], ...over }) as Sample;

const auditor = who("auditor");

describe("requisitions follow the access matrix", () => {
  it("an auditor cannot submit even their own requisition, nor approve one", () => {
    expect(transitionRequisition(req({ requestedBy: auditor.id }), "submitted", ctx(auditor)).ok).toBe(false);
    expect(transitionRequisition(req({ status: "submitted" }), "approved", ctx(auditor)).ok).toBe(false);
  });
  it("a designer submits their own but cannot approve; an inactive founder can do nothing", () => {
    expect(transitionRequisition(req(), "submitted", ctx(who("designer"))).ok).toBe(true);
    expect(transitionRequisition(req({ status: "submitted" }), "approved", ctx(who("designer"))).ok).toBe(false);
    const gone = who("founder", { status: "inactive" });
    expect(transitionRequisition(req({ status: "submitted" }), "approved", ctx(gone)).ok).toBe(false);
    expect(transitionRequisition(req(), "submitted", ctx(gone)).ok).toBe(false);
  });
});

describe("quote requests follow the access matrix", () => {
  it.each(["designer", "finance", "warehouse", "qc", "auditor"] as const)("%s cannot send, record, award or cancel", (role) => {
    const u = who(role);
    expect(sendRfq(rfq({ status: "draft", quotes: [] }), ctx(u)).ok).toBe(false);
    expect(recordQuote(rfq({ status: "sent" }), rfq().quotes[0], "A", ctx(u)).ok).toBe(false);
    expect(awardRfq(rfq(), "a", "A", ctx(u)).ok).toBe(false);
    expect(cancelRfq(rfq(), ctx(u)).ok).toBe(false);
  });
  it("sourcing and the founder can", () => {
    for (const role of ["sourcing", "founder"] as const) expect(awardRfq(rfq(), "a", "A", ctx(who(role))).ok).toBe(true);
  });
});

describe("samples follow the access matrix", () => {
  it("an auditor changes nothing: not received, no new round, no approval at either slot", () => {
    expect(markSampleReceived(sample({ status: "requested" }), ctx(auditor)).ok).toBe(false);
    expect(newSampleRound(sample({ status: "rejected" }), ctx(auditor), []).ok).toBe(false);
    expect(approveSample(sample(), "designer", ctx(auditor)).ok).toBe(false);
    expect(rejectSample(sample({ status: "designer-approved" }), "founder", "no", ctx(auditor)).ok).toBe(false);
    expect(canActOnSlot(auditor, "designer")).toBe(false);
    expect(canActOnSlot(auditor, "founder")).toBe(false);
  });
  it("each slot belongs to its own key, and a switched-off account has neither", () => {
    expect(canActOnSlot(who("designer"), "designer")).toBe(true);
    expect(canActOnSlot(who("designer"), "founder")).toBe(false);
    expect(canActOnSlot(who("founder"), "founder")).toBe(true);
    expect(canActOnSlot(who("founder", { status: "inactive" }), "founder")).toBe(false);
  });
});
