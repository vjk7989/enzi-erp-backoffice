import { describe, expect, it } from "vitest";

import type { ApprovalRule } from "./approvals";
import { amendOrder, decideApproval, isEditable, canTransition, submitOrSend, type Actor, type PoLine, type PurchaseOrder } from "./purchase-order";

const AT = "2026-12-10T10:00:00.000Z";
const LATER = "2026-12-11T10:00:00.000Z";
const rule = (over: Partial<ApprovalRule>): ApprovalRule => ({ id: "r", createdAt: "t", updatedAt: "t", document: "po", name: "r", minValueInr: 0, levels: ["founder"], active: true, ...over });
const RULES = [rule({ id: "a", minValueInr: 200000, levels: ["founder"] }), rule({ id: "b", minValueInr: 1000000, levels: ["founder", "finance"] })];
const who = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });

const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "m", qty: 1000, uom: "m", rate: 100, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, ...over });
const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "po1", createdAt: "t", updatedAt: "t", number: "PO-1", status: "draft", companyId: "co-in", supplierId: "s", deliverToId: "l", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-12-01", lines: [line()], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...over,
});

describe("send to supplier", () => {
  it("goes straight out when no rule applies", () => {
    const sent = submitOrSend(po(), RULES, who("sourcing"), AT);
    expect(sent.status).toBe("sent");
    expect(sent.approval).toBeUndefined();
  });
  it("waits for approval when a rule applies, with every level pending", () => {
    const p = submitOrSend(po({ lines: [line({ rate: 500 })] }), RULES, who("sourcing"), AT);
    expect(p.status).toBe("pending-approval");
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(p.history[0].text).toContain("Sent for approval");
  });
  it("two levels above 10 lakh", () => {
    const p = submitOrSend(po({ lines: [line({ rate: 1200 })] }), RULES, who("sourcing"), AT);
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["founder", "finance"]);
  });
  it("tax and charges count towards the value", () => {
    const p = po({ lines: [line({ rate: 190, taxPct: 5 })], charges: { freight: 1000, insurance: 0, duty: 0, other: 0 } });
    expect(submitOrSend(p, RULES, who("sourcing"), AT).status).toBe("pending-approval");
  });
  it("only a draft, and only someone who may move an order along", () => {
    expect(() => submitOrSend(po({ status: "sent" }), RULES, who("sourcing"), AT)).toThrow();
    expect(() => submitOrSend(po(), RULES, who("finance"), AT)).toThrow();
  });
  it("a pending order cannot be edited or sent by hand", () => {
    const p = submitOrSend(po({ lines: [line({ rate: 500 })] }), RULES, who("sourcing"), AT);
    expect(isEditable(p)).toBe(false);
    expect(canTransition(p, "sent", who("sourcing"))).toBe(false);
  });
});

describe("deciding", () => {
  const pending = () => submitOrSend(po({ lines: [line({ rate: 1200 })] }), RULES, who("sourcing"), AT);
  it("the last approval sends the order, level by level", () => {
    const one = decideApproval(pending(), { type: "approve" }, who("founder"), AT);
    expect(one.status).toBe("pending-approval");
    expect(() => decideApproval(one, { type: "approve" }, who("founder"), AT)).toThrow();
    const two = decideApproval(one, { type: "approve" }, who("finance"), LATER);
    expect(two.status).toBe("sent");
    expect(two.history.map((h) => h.text)).toContain("Sent to the supplier");
  });
  it("sourcing cannot approve", () => {
    expect(() => decideApproval(pending(), { type: "approve" }, who("sourcing"), AT)).toThrow();
  });
  it("reject needs a note and sends the order back to draft with the note kept", () => {
    expect(() => decideApproval(pending(), { type: "reject", note: " " }, who("founder"), AT)).toThrow();
    const back = decideApproval(pending(), { type: "reject", note: "Too dear" }, who("founder"), AT);
    expect(back.status).toBe("draft");
    expect(back.approval?.levels[0].note).toBe("Too dear");
    expect(isEditable(back)).toBe(true);
  });
  it("return and withdraw go back to draft; withdraw is the submitter's only", () => {
    expect(decideApproval(pending(), { type: "return", comment: "Split" }, who("founder"), AT).status).toBe("draft");
    expect(() => decideApproval(pending(), { type: "withdraw" }, who("founder"), AT)).toThrow();
    const w = decideApproval(pending(), { type: "withdraw" }, who("sourcing"), AT);
    expect(w.status).toBe("draft");
    expect(w.approval?.outcome).toBe("withdrawn");
  });
  it("a draft cannot be decided", () => {
    expect(() => decideApproval(po(), { type: "approve" }, who("founder"), AT)).toThrow();
  });
});

describe("amendments on a sent order", () => {
  const sent = (over: Partial<PurchaseOrder> = {}) => po({ status: "sent", lines: [line({ rate: 100 })], ...over });
  it("a draft change records nothing", () => {
    const d = amendOrder(po(), { lines: [line({ rate: 150 })] }, who("founder"), AT, RULES);
    expect(d.revision).toBeUndefined();
    expect(d.amendments).toBeUndefined();
  });
  it("a price change bumps the revision and logs old and new", () => {
    const a = amendOrder(sent(), { lines: [line({ rate: 110 })] }, who("founder"), AT, RULES);
    expect(a.revision).toBe(1);
    expect(a.status).toBe("sent");
    expect(a.amendments).toEqual([{ version: 1, at: AT, by: "founder", field: "Line 1 rate", from: "100", to: "110" }]);
    const b = amendOrder(a, { lines: [line({ rate: 110, qty: 900 })] }, who("founder"), LATER, RULES);
    expect(b.revision).toBe(2);
    expect(b.amendments?.map((x) => [x.version, x.field, x.from, x.to])).toEqual([[2, "Line 1 quantity", "1000", "900"], [1, "Line 1 rate", "100", "110"]]);
  });
  it("no change to rate or quantity leaves the revision alone", () => {
    const a = amendOrder(sent(), { lines: [line({ dueDate: "2027-01-01" })] }, who("founder"), AT, RULES);
    expect(a.revision).toBeUndefined();
  });
  it("a new value that needs approval sends it back to pending-approval", () => {
    const a = amendOrder(sent(), { lines: [line({ rate: 500 })] }, who("founder"), AT, RULES);
    expect(a.status).toBe("pending-approval");
    expect(a.revision).toBe(1);
    expect(a.approval?.revision).toBe(1);
    expect(a.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
  });
  it("the new value includes the edited charges", () => {
    const a = amendOrder(sent(), { lines: [line({ rate: 101 })], charges: { freight: 150000, insurance: 0, duty: 0, other: 0 } }, who("founder"), AT, RULES);
    expect(a.status).toBe("pending-approval");
    expect(a.charges.freight).toBe(150000);
  });
  it("a cut never needs re-approval, even if it stays above a threshold", () => {
    const big = sent({ lines: [line({ rate: 500 })], approvedTotalInr: 500000 });
    const a = amendOrder(big, { lines: [line({ rate: 400 })] }, who("founder"), AT, RULES);
    expect(a.status).toBe("sent");
    expect(a.revision).toBe(1);
  });
  it("a rise above the total at the last approval needs it again, other edits count too", () => {
    const big = sent({ lines: [line({ rate: 300 })], approvedTotalInr: 300000 });
    expect(amendOrder(big, { lines: [line({ rate: 301 })] }, who("founder"), AT, RULES).status).toBe("pending-approval");
    expect(amendOrder(big, { lines: big.lines, fxRate: 2 }, who("founder"), AT, RULES).status).toBe("pending-approval");
    expect(amendOrder(big, { lines: [...big.lines, line({ id: "l2", rate: 1 })] }, who("founder"), AT, RULES).status).toBe("pending-approval");
  });
  it("sending or approving records the total to compare against later", () => {
    expect(submitOrSend(po(), RULES, who("sourcing"), AT).approvedTotalInr).toBe(100000);
    const p = submitOrSend(po({ lines: [line({ rate: 500 })] }), RULES, who("sourcing"), AT);
    expect(decideApproval(p, { type: "approve" }, who("founder"), AT).approvedTotalInr).toBe(500000);
  });
  it("once the supplier has confirmed, the change is logged but not re-approved", () => {
    const a = amendOrder(sent({ status: "confirmed" }), { lines: [line({ rate: 500 })] }, who("founder"), AT, RULES);
    expect(a.status).toBe("confirmed");
    expect(a.revision).toBe(1);
  });
});
