// S1.20.4c edges: requisition, quote-request and sample membership comes only from can() (ADR-030, addendum 2).
// Every expectation is read from the ACTIONS/ROLES matrix, so a matrix change moves these tests with it.
import { describe, expect, it } from "vitest";

import { ROLES, can } from "../access";
import type { UserRole } from "../masters";
import { awardRfq, cancelRfq, recordQuote, sendRfq, type Rfq, type SupplierQuote } from "./quote-request";
import { transitionRequisition, type Actor, type Requisition } from "./requisition";
import { approveSample, canActOnSlot, markSampleReceived, newSampleRound, rejectSample, type Sample } from "./sample";

const AT = "2026-12-10T10:00:00.000Z";
const user = (role: UserRole, id = `u-${role}`): Actor => ({ id, name: `Name ${role}`, role });
const ctx = (u: Actor) => ({ user: u, at: AT });
const allows = (role: UserRole, key: string) => can({ role, status: "active" }, key);
const ROLE_IDS = ROLES.map((r) => r.id);

const req = (over: Partial<Requisition> = {}): Requisition => ({
  id: "r1",
  createdAt: "t",
  updatedAt: "t",
  number: "REQ-000001",
  requestedBy: "u-someone-else",
  reason: "Autumn drop",
  neededBy: "2026-12-30",
  lines: [{ description: "Jersey", qty: 10, uom: "kg" }],
  status: "submitted",
  history: [],
  ...over,
});

const quote = (supplierId: string): SupplierQuote => ({
  supplierId,
  receivedAt: "2026-12-09",
  currency: "INR",
  fxToInr: 1,
  leadTimeDays: 20,
  validUntil: "2027-01-31",
  rates: { l1: 100 },
});

const rfq = (over: Partial<Rfq> = {}): Rfq => ({
  id: "q1",
  createdAt: "t",
  updatedAt: "t",
  number: "RFQ-000001",
  title: "Jersey",
  dueDate: "2026-12-20",
  supplierIds: ["a", "b"],
  lines: [{ id: "l1", description: "Jersey", qty: 10, uom: "kg" }],
  quotes: [],
  status: "draft",
  history: [],
  ...over,
});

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

describe("requisitions: role membership from can()", () => {
  it.each(ROLE_IDS)("%s submits their own draft only when requisition.raise allows", (role) => {
    const me = user(role);
    const r = transitionRequisition(req({ status: "draft", requestedBy: me.id }), "submitted", ctx(me));
    expect(r.ok).toBe(allows(role, "requisition.raise"));
  });

  it.each(ROLE_IDS)("%s withdraws their own submitted requisition only when requisition.raise allows", (role) => {
    const me = user(role);
    const r = transitionRequisition(req({ requestedBy: me.id }), "withdrawn", ctx(me));
    expect(r.ok).toBe(allows(role, "requisition.raise"));
  });

  it.each(ROLE_IDS)("%s submits or withdraws someone else's only with requisition.raise and requisition.override", (role) => {
    const expected = allows(role, "requisition.raise") && allows(role, "requisition.override");
    expect(transitionRequisition(req({ status: "draft" }), "submitted", ctx(user(role))).ok).toBe(expected);
    expect(transitionRequisition(req(), "withdrawn", ctx(user(role))).ok).toBe(expected);
  });

  it.each(ROLE_IDS)("%s approves, rejects and converts only when requisition.approve allows", (role) => {
    const expected = allows(role, "requisition.approve");
    const u = user(role);
    expect(transitionRequisition(req(), "approved", ctx(u)).ok).toBe(expected);
    expect(transitionRequisition(req(), "rejected", ctx(u), { reason: "Over budget" }).ok).toBe(expected);
    expect(transitionRequisition(req({ status: "approved" }), "converted", ctx(u)).ok).toBe(expected);
  });

  it("owning a requisition does not let you approve it without requisition.approve", () => {
    const kabir = user("designer");
    expect(transitionRequisition(req({ requestedBy: kabir.id }), "approved", ctx(kabir)).ok).toBe(false);
  });

  it("the founder withdraws someone else's submitted requisition; sourcing is refused", () => {
    const founderWithdraw = transitionRequisition(req({ requestedBy: "u-kabir" }), "withdrawn", ctx(user("founder")));
    expect(founderWithdraw.ok).toBe(true);
    if (founderWithdraw.ok) expect(founderWithdraw.patch.status).toBe("withdrawn");
    const sourcingWithdraw = transitionRequisition(req({ requestedBy: "u-kabir" }), "withdrawn", ctx(user("sourcing")));
    expect(sourcingWithdraw).toEqual({ ok: false, error: "Only the person who asked, or the founder, can do that." });
  });

  it("an auditor who is the recorded requester still cannot submit or withdraw", () => {
    const anil = user("auditor");
    expect(transitionRequisition(req({ status: "draft", requestedBy: anil.id }), "submitted", ctx(anil)).ok).toBe(false);
    expect(transitionRequisition(req({ requestedBy: anil.id }), "withdrawn", ctx(anil)).ok).toBe(false);
  });

  it("per-record status rules still bind the founder: no withdraw from draft or approved, no approve from draft", () => {
    const f = user("founder");
    expect(transitionRequisition(req({ status: "draft" }), "withdrawn", ctx(f)).ok).toBe(false);
    expect(transitionRequisition(req({ status: "approved" }), "withdrawn", ctx(f)).ok).toBe(false);
    expect(transitionRequisition(req({ status: "draft" }), "approved", ctx(f)).ok).toBe(false);
    expect(transitionRequisition(req(), "rejected", ctx(f), { reason: "  " }).ok).toBe(false);
  });
});

describe("quote requests: role membership from can()", () => {
  it.each(ROLE_IDS)("%s sends, records and cancels only when quote.manage allows", (role) => {
    const expected = allows(role, "quote.manage");
    const c = ctx(user(role));
    expect(sendRfq(rfq(), c).ok).toBe(expected);
    expect(recordQuote(rfq({ status: "sent" }), quote("a"), "A", c).ok).toBe(expected);
    expect(cancelRfq(rfq({ status: "sent" }), c).ok).toBe(expected);
  });

  it.each(ROLE_IDS)("%s awards only when quote.award allows", (role) => {
    const r = awardRfq(rfq({ status: "quotes-in", quotes: [quote("a")] }), "a", "A", ctx(user(role)));
    expect(r.ok).toBe(allows(role, "quote.award"));
  });

  it("requisition.raise alone does not let anyone send, record, cancel or award", () => {
    const raisersOnly = ROLE_IDS.filter((r) => allows(r, "requisition.raise") && !allows(r, "quote.manage") && !allows(r, "quote.award"));
    expect(raisersOnly.length).toBeGreaterThan(0);
    for (const role of raisersOnly) {
      const c = ctx(user(role));
      expect(sendRfq(rfq(), c).ok, role).toBe(false);
      expect(awardRfq(rfq({ status: "quotes-in", quotes: [quote("a")] }), "a", "A", c).ok, role).toBe(false);
    }
  });

  it("status rules still bind a buyer: a sent request cannot be sent again, a draft cannot be awarded", () => {
    const c = ctx(user("founder"));
    expect(sendRfq(rfq({ status: "sent" }), c).ok).toBe(false);
    expect(awardRfq(rfq({ status: "draft", quotes: [quote("a")] }), "a", "A", c).ok).toBe(false);
  });
});

describe("samples: role membership from can()", () => {
  it.each(ROLE_IDS)("%s marks received and starts a new round only when sample.manage allows", (role) => {
    const expected = allows(role, "sample.manage");
    const c = ctx(user(role));
    expect(markSampleReceived(sample({ status: "requested" }), c).ok).toBe(expected);
    expect(newSampleRound(sample({ status: "rejected" }), c, []).ok).toBe(expected);
  });

  it.each(ROLE_IDS)("%s acts on the designer slot iff sample.approveDesigner, the founder slot iff sample.approveFounder", (role) => {
    const u = user(role);
    expect(canActOnSlot(u, "designer")).toBe(allows(role, "sample.approveDesigner"));
    expect(canActOnSlot(u, "founder")).toBe(allows(role, "sample.approveFounder"));
    expect(approveSample(sample({ status: "received" }), "designer", ctx(u)).ok).toBe(allows(role, "sample.approveDesigner"));
    expect(approveSample(sample({ status: "designer-approved" }), "founder", ctx(u)).ok).toBe(allows(role, "sample.approveFounder"));
    expect(rejectSample(sample({ status: "received" }), "designer", "Too thin", ctx(u)).ok).toBe(allows(role, "sample.approveDesigner"));
    expect(rejectSample(sample({ status: "designer-approved" }), "founder", "Off shade", ctx(u)).ok).toBe(allows(role, "sample.approveFounder"));
  });

  it("no role holds both slot keys, so each slot has its own approver", () => {
    for (const role of ROLE_IDS) expect(allows(role, "sample.approveDesigner") && allows(role, "sample.approveFounder"), role).toBe(false);
  });

  it("slot order still holds: the founder cannot take the founder step before the designer has approved", () => {
    const r = approveSample(sample({ status: "received" }), "founder", ctx(user("founder")));
    expect(r).toEqual({ ok: false, error: "The designer has to approve first." });
  });

  it("the designer cannot act again once their step is done", () => {
    const r = approveSample(sample({ status: "designer-approved" }), "designer", ctx(user("designer")));
    expect(r.ok).toBe(false);
  });
});

describe("an inactive founder is refused everything", () => {
  // Actor carries no status field, but can() reads it at run time: a switched-off account must not act.
  const off = { ...user("founder"), status: "inactive" as const };
  const c = ctx(off);

  it("requisitions: own submit, anyone's withdraw, approve", () => {
    expect(transitionRequisition(req({ status: "draft", requestedBy: off.id }), "submitted", c).ok).toBe(false);
    expect(transitionRequisition(req(), "withdrawn", c).ok).toBe(false);
    expect(transitionRequisition(req(), "approved", c).ok).toBe(false);
  });

  it("own withdraw is refused too: ownership does not stand in for an active account", () => {
    expect(transitionRequisition(req({ requestedBy: off.id }), "withdrawn", c).ok).toBe(false);
  });

  it("quotes: send, record, cancel, award", () => {
    expect(sendRfq(rfq(), c).ok).toBe(false);
    expect(recordQuote(rfq({ status: "sent" }), quote("a"), "A", c).ok).toBe(false);
    expect(cancelRfq(rfq({ status: "sent" }), c).ok).toBe(false);
    expect(awardRfq(rfq({ status: "quotes-in", quotes: [quote("a")] }), "a", "A", c).ok).toBe(false);
  });

  it("samples: received, new round, the founder slot", () => {
    expect(markSampleReceived(sample({ status: "requested" }), c).ok).toBe(false);
    expect(newSampleRound(sample({ status: "rejected" }), c, []).ok).toBe(false);
    expect(canActOnSlot(off, "founder")).toBe(false);
    expect(approveSample(sample({ status: "designer-approved" }), "founder", c).ok).toBe(false);
  });
});

describe("a role change mid-session takes effect on the next check", () => {
  it("sourcing demoted to designer loses approve and award, gains the designer slot", () => {
    const aditi: Actor = user("sourcing", "u-aditi");
    expect(transitionRequisition(req(), "approved", ctx(aditi)).ok).toBe(true);
    expect(canActOnSlot(aditi, "designer")).toBe(false);
    aditi.role = "designer";
    expect(transitionRequisition(req(), "approved", ctx(aditi)).ok).toBe(false);
    expect(awardRfq(rfq({ status: "quotes-in", quotes: [quote("a")] }), "a", "A", ctx(aditi)).ok).toBe(false);
    expect(canActOnSlot(aditi, "designer")).toBe(true);
  });

  it("a designer promoted to founder gains the override and the founder slot, loses the designer slot", () => {
    const kabir: Actor = user("designer", "u-kabir");
    expect(transitionRequisition(req({ requestedBy: "u-other" }), "withdrawn", ctx(kabir)).ok).toBe(false);
    kabir.role = "founder";
    expect(transitionRequisition(req({ requestedBy: "u-other" }), "withdrawn", ctx(kabir)).ok).toBe(true);
    expect(canActOnSlot(kabir, "founder")).toBe(true);
    expect(canActOnSlot(kabir, "designer")).toBe(false);
  });
});
