import { describe, expect, it } from "vitest";
import type { ApprovalRule } from "./approvals";
import { applyTransition, canReceive, canTransition, decideApproval, poLifecycle, poStatusLabel, PurchaseOrderSchema, submitOrSend, type Actor, type PoLine, type PurchaseOrder } from "./purchase-order";
import { canIssueMaterials, issuedQty, issueMaterials, maxIssuable, requiredQty, toIssueQty } from "./work-order";

const AT = "2026-12-10T10:00:00.000Z";
const who = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "gar", qty: 1000, uom: "pcs", rate: 50, taxPct: 0, tolerancePct: 5, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, ...over });
const wo = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "wo1", createdAt: "t", updatedAt: "t", number: "PO-1", status: "sent", kind: "job-work", companyId: "co-in", supplierId: "s", deliverToId: "l", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-12-01", lines: [line()], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [],
  components: [{ materialId: "fab", qtyPerUnit: 0.25, uom: "kg" }], ...over,
});
const rule = (over: Partial<ApprovalRule>): ApprovalRule => ({ id: "r", createdAt: "t", updatedAt: "t", document: "work-order", name: "r", minValueInr: 100000, levels: ["founder"], active: true, ...over });

describe("required quantity", () => {
  it("is per-unit quantity times the total order quantity", () => {
    const p = wo({ lines: [line({ qty: 600 }), line({ id: "l2", qty: 400 })] });
    expect(requiredQty(p, p.components![0])).toBe(250);
  });
  it("to issue falls as issues are recorded, and never goes below zero", () => {
    const p = issueMaterials(wo(), [{ materialId: "fab", qty: 100 }], who("warehouse"), AT);
    expect(issuedQty(p, "fab")).toBe(100);
    expect(toIssueQty(p, p.components![0])).toBe(150);
    expect(toIssueQty({ ...p, issues: [{ id: "x", lines: [{ materialId: "fab", qty: 260 }], by: "b", at: AT }] }, p.components![0])).toBe(0);
  });
});

describe("issuing materials", () => {
  it("a partial issue is recorded and the first one moves released to materials-issued", () => {
    const p = issueMaterials(wo(), [{ materialId: "fab", qty: 100 }], who("warehouse"), AT, " first lot ");
    expect(p.status).toBe("materials-issued");
    expect(p.issues).toHaveLength(1);
    expect(p.issues![0]).toMatchObject({ by: "warehouse", at: AT, note: "first lot" });
    const q = issueMaterials(p, [{ materialId: "fab", qty: 150 }], who("warehouse"), AT);
    expect(q.status).toBe("materials-issued");
    expect(q.issues).toHaveLength(2);
  });
  it("refuses an over-issue beyond required + 5%, in total", () => {
    expect(maxIssuable(wo(), wo().components![0])).toBe(262.5);
    expect(() => issueMaterials(wo(), [{ materialId: "fab", qty: 262.6 }], who("warehouse"), AT)).toThrow(/5%/);
    const p = issueMaterials(wo(), [{ materialId: "fab", qty: 200 }], who("warehouse"), AT);
    expect(() => issueMaterials(p, [{ materialId: "fab", qty: 62.6 }], who("warehouse"), AT)).toThrow();
    expect(issueMaterials(p, [{ materialId: "fab", qty: 62.5 }], who("warehouse"), AT).issues).toHaveLength(2);
  });
  it("refuses nothing-to-issue, unknown materials, goods orders and the wrong status", () => {
    expect(() => issueMaterials(wo(), [{ materialId: "fab", qty: 0 }], who("warehouse"), AT)).toThrow();
    expect(() => issueMaterials(wo(), [{ materialId: "zzz", qty: 1 }], who("warehouse"), AT)).toThrow();
    expect(() => issueMaterials(wo({ kind: undefined }), [{ materialId: "fab", qty: 1 }], who("warehouse"), AT)).toThrow();
    expect(() => issueMaterials(wo({ status: "draft" }), [{ materialId: "fab", qty: 1 }], who("warehouse"), AT)).toThrow();
  });
  it("only roles that hold receipt.post may issue", () => {
    expect(canIssueMaterials(wo(), who("warehouse"))).toBe(true);
    expect(canIssueMaterials(wo(), who("auditor"))).toBe(false);
    expect(canIssueMaterials(wo(), who("designer"))).toBe(false);
    expect(() => issueMaterials(wo(), [{ materialId: "fab", qty: 1 }], who("auditor"), AT)).toThrow();
  });
});

describe("work-order status flow", () => {
  it("release, issue, start work, receive, close; confirmed and shipped do not apply", () => {
    expect(canTransition(wo({ status: "draft" }), "sent", who("sourcing"))).toBe(true);
    expect(canTransition(wo(), "confirmed", who("sourcing"))).toBe(false);
    expect(canTransition(wo(), "in-production", who("sourcing"))).toBe(false);
    expect(canTransition(wo({ status: "materials-issued" }), "in-production", who("sourcing"))).toBe(true);
    expect(canTransition(wo({ status: "in-production" }), "shipped", who("sourcing"))).toBe(false);
    expect(canTransition(wo({ status: "received" }), "closed", who("sourcing"))).toBe(true);
    expect(applyTransition(wo({ status: "materials-issued" }), "in-production", who("sourcing"), AT).history[0].text).toBe("Started work");
  });
  it("receipts work once work is in progress", () => {
    expect(canReceive(wo({ status: "in-production" }))).toBe(true);
    expect(canReceive(wo({ status: "materials-issued" }))).toBe(false);
  });
  it("goods orders keep their flow", () => {
    const g = wo({ kind: undefined, status: "sent" });
    expect(canTransition(g, "confirmed", who("sourcing"))).toBe(true);
    expect(canTransition({ ...g, status: "in-production" }, "shipped", who("sourcing"))).toBe(true);
    expect(canTransition({ ...g, status: "in-production" }, "closed", who("sourcing"))).toBe(false);
    expect(canTransition(g, "materials-issued", who("sourcing"))).toBe(false);
  });
  it("labels and lifecycle follow the kind", () => {
    expect(poStatusLabel(wo())).toBe("Released");
    expect(poStatusLabel(wo({ status: "in-production" }))).toBe("In progress");
    expect(poStatusLabel(wo({ kind: undefined }))).toBe("Sent");
    expect(poLifecycle(wo())).toContain("materials-issued");
    expect(poLifecycle(wo({ kind: undefined }))).not.toContain("materials-issued");
  });
});

describe("approvals for work orders", () => {
  const rules = [rule({}), rule({ id: "p", document: "po", minValueInr: 0, levels: ["finance"] })];
  it("uses the work-order rule: above 1 lakh goes to the founder", () => {
    const big = wo({ status: "draft", lines: [line({ rate: 101 })] });
    const p = submitOrSend(big, rules, who("sourcing"), AT);
    expect(p.status).toBe("pending-approval");
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(decideApproval(p, { type: "approve" }, who("founder"), AT).status).toBe("sent");
  });
  it("below the threshold it is released straight away, and a po rule does not apply", () => {
    expect(submitOrSend(wo({ status: "draft" }), rules, who("sourcing"), AT).status).toBe("sent");
  });
});

describe("schema", () => {
  it("a goods order without kind still parses, and a work order with components and issues parses", () => {
    expect(PurchaseOrderSchema.safeParse(wo({ kind: undefined, components: undefined })).success).toBe(true);
    const p = issueMaterials(wo(), [{ materialId: "fab", qty: 10 }], who("warehouse"), AT);
    expect(PurchaseOrderSchema.safeParse(p).success).toBe(true);
    expect(PurchaseOrderSchema.safeParse(wo({ components: [{ materialId: "fab", qtyPerUnit: 0, uom: "kg" }] })).success).toBe(false);
  });
});
