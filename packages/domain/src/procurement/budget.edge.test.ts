import { describe, expect, it } from "vitest";

import type { ApprovalRule } from "./approvals";
import { BudgetSchema, budgetMeterText, budgetProblem, budgetUse, budgetValueInr, countsAgainstBudget, overBudgetReason, type Budget } from "./budget";
import { amendOrder, PO_STATUSES, PurchaseOrderSchema, submitOrSend, withFounder, type Actor, type PoLine, type PurchaseOrder } from "./purchase-order";

const AT = "2026-12-10T10:00:00.000Z";
const who = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const rule = (over: Partial<ApprovalRule>): ApprovalRule => ({ id: "r", createdAt: "t", updatedAt: "t", document: "po", name: "r", minValueInr: 0, levels: ["founder"], active: true, ...over });
const RULES = [rule({ minValueInr: 200000, levels: ["founder"] })];
const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "m", qty: 100, uom: "m", rate: 500, taxPct: 5, tolerancePct: 5, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, ...over });
const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "po1", createdAt: "t", updatedAt: "t", number: "PO-1", status: "draft", companyId: "co-in", supplierId: "s", deliverToId: "l", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-12-01", lines: [line()], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...over,
});
const withValue = (inr: number, over: Partial<PurchaseOrder> = {}) => po({ lines: [line({ qty: 1, rate: inr })], ...over });
const budget: Budget = { id: "b1", createdAt: "t", updatedAt: "t", season: "SS27", departmentId: "d1", amountInr: 1200000 };
const LABEL = "SS27 · Unisex tops";
const committed = [374400, 310000, 272000, 81600, 34000].map((v, i) => withValue(v, { id: `c${i}`, status: "sent", budgetId: "b1" }));
const REASON = "Over budget: SS27 · Unisex tops is over by ₹22,000 with this order, so the founder decides.";

describe("R1 budget value edges", () => {
  it("rounds each line to the paisa before summing, then the total to the rupee", () => {
    // each line 0.005 → 0.01; two lines 0.02 × fx 100 = ₹2 (unrounded lines would give ₹1)
    const p = po({ fxRate: 100, lines: [line({ id: "a", qty: 1, rate: 0.005 }), line({ id: "b", qty: 1, rate: 0.005 })] });
    expect(budgetValueInr(p)).toBe(2);
    expect(budgetValueInr(withValue(10.5))).toBe(11);
    expect(budgetValueInr(withValue(10.49))).toBe(10);
  });
  it("charges are converted at the order's rate along with the lines; tax is never added", () => {
    const p = po({ fxRate: 2, lines: [line({ qty: 10, rate: 100, taxPct: 18 })], charges: { freight: 10, insurance: 20, duty: 30, other: 40 } });
    expect(budgetValueInr(p)).toBe((1000 + 100) * 2);
  });
  it("a fully cancelled line counts 0; a missing cancelledQty counts as 0 cancelled", () => {
    const p = po({ lines: [line({ id: "a", qty: 50, cancelledQty: 50 }), line({ id: "b", qty: 10, rate: 500 })] });
    expect(budgetValueInr(p)).toBe(5000);
  });
});

describe("R2 what counts edges", () => {
  it("every status except draft and cancelled counts when the order has a budget", () => {
    for (const status of PO_STATUSES) {
      expect(countsAgainstBudget({ status, budgetId: "b1" })).toBe(status !== "draft" && status !== "cancelled");
      expect(countsAgainstBudget({ status, budgetId: undefined })).toBe(false);
    }
  });
  it("the current order is excluded from committed by id even when it already counts; left is unchanged", () => {
    const pos = [...committed];
    const cur = pos[1]; // the ₹3,10,000 order being edited
    const use = budgetUse(budget, pos, cur);
    expect(use).toMatchObject({ committedInr: 762000, thisInr: 310000, leftInr: 128000, over: false });
  });
  it("a current order without an id adds to committed (new draft), and with no current thisInr is 0", () => {
    expect(budgetUse(budget, committed, withValue(1000))).toMatchObject({ committedInr: 1072000, thisInr: 1000, leftInr: 127000 });
    expect(budgetUse(budget, committed)).toMatchObject({ thisInr: 0, thisPct: 0, leftInr: 128000, leftPct: 11, committedPct: 89 });
  });
  it("exactly 0 left is not over; ₹1 over is over with leftInr -1", () => {
    expect(budgetUse(budget, committed, withValue(128000))).toMatchObject({ leftInr: 0, over: false, leftPct: 0 });
    expect(budgetUse(budget, committed, withValue(128001))).toMatchObject({ leftInr: -1, over: true });
  });
  it("an empty order list commits 0", () => {
    expect(budgetUse(budget, [])).toMatchObject({ committedInr: 0, committedPct: 0, leftInr: 1200000, leftPct: 100, over: false });
  });
});

describe("R3 meter and reason edges", () => {
  it("₹1,28,001 reads the full over sentence and the reason names ₹1", () => {
    const use = budgetUse(budget, committed, withValue(128001));
    expect(budgetMeterText(LABEL, use)).toBe("SS27 · Unisex tops: 89 % committed, this order +11 %, over by ₹1");
    expect(overBudgetReason(LABEL, use)).toBe("Over budget: SS27 · Unisex tops is over by ₹1 with this order, so the founder decides.");
  });
  it("no current order and already over: no 'this order' part, amount in Indian grouping", () => {
    const pos = [withValue(1646500, { id: "x", status: "pending-approval", budgetId: "b1" })];
    const use = budgetUse({ id: "b1", amountInr: 1500000 }, pos);
    expect(budgetMeterText("SS27 · Unisex layers", use)).toBe("SS27 · Unisex layers: 110 % committed, over by ₹1,46,500");
    expect(overBudgetReason("SS27 · Unisex layers", use)).toBe("Over budget: SS27 · Unisex layers is over by ₹1,46,500 with this order, so the founder decides.");
  });
});

describe("R4 withFounder edges", () => {
  it("two levels without founder gain founder as a third; the input is not changed", () => {
    const input = ["finance", "finance"] as const;
    expect(withFounder(input)).toEqual(["finance", "finance", "founder"]);
    expect(input).toEqual(["finance", "finance"]);
  });
});

describe("R4 send with over budget", () => {
  const draft = po({ lines: [line({ qty: 300 })] }); // R1 ₹1,50,000; ₹1,57,500 with tax
  it("a sub-₹2L draft without a reason is sent at once, with no extra history line", () => {
    const p = submitOrSend(draft, RULES, who("sourcing"), AT);
    expect(p.status).toBe("sent");
    expect(p.approvedTotalInr).toBe(157500);
    expect(p.history).toHaveLength(1);
    expect(p.history.some((h) => h.text.startsWith("Over budget"))).toBe(false);
  });
  it("history[0] and history[1] are exact; the reason appears once", () => {
    const p = submitOrSend(draft, RULES, who("sourcing"), AT, undefined, REASON);
    expect(p.history[0].text).toBe("Sent for approval (founder)");
    expect(p.history[1].text).toBe(REASON);
    expect(p.history.filter((h) => h.text === REASON)).toHaveLength(1);
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
  });
  it("when the rule already has the founder, levels are unchanged and the reason is still recorded", () => {
    const rules = [rule({ minValueInr: 100000, levels: ["founder", "finance"] })];
    const p = submitOrSend(draft, rules, who("sourcing"), AT, undefined, REASON);
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["founder", "finance"]);
    expect(p.history.slice(0, 2).map((h) => h.text)).toEqual(["Sent for approval (founder then finance)", REASON]);
  });
  it("three rule levels without founder: the third becomes the founder", () => {
    const rules = [rule({ minValueInr: 100000, levels: ["finance", "finance", "finance"] })];
    expect(submitOrSend(draft, rules, who("sourcing"), AT, undefined, REASON).approval?.levels.map((l) => l.role)).toEqual(["finance", "finance", "founder"]);
  });
  it("over ₹2L without a reason behaves as today: founder only, no reason line", () => {
    const big = po({ lines: [line({ qty: 400 })] }); // ₹2,10,000 with tax
    const p = submitOrSend(big, RULES, who("sourcing"), AT);
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(p.history.map((h) => h.text)).toEqual(["Sent for approval (founder)"]);
  });
});

describe("R4 amend with over budget", () => {
  const sent = po({ status: "sent", approvedTotalInr: 52500, revision: 0 });
  const grown = { lines: [line({ qty: 120 })] };
  it("a grown order under a finance rule gets finance then founder", () => {
    const rules = [rule({ minValueInr: 50000, levels: ["finance"] })];
    const p = amendOrder(sent, grown, who("sourcing"), AT, rules, undefined, REASON);
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["finance", "founder"]);
    expect(p.history[0].text).toBe("Sent for approval (finance then founder)");
    expect(p.history[1].text).toBe(REASON);
  });
  it("same total as approved never re-approves, even with a reason", () => {
    const p = amendOrder(sent, { lines: [line({ qty: 100, rate: 500 })], notes: "x" }, who("sourcing"), AT, RULES, undefined, REASON);
    expect(p.status).toBe("sent");
    expect(p.approval).toBeUndefined();
  });
  it("a grown order past 'sent' (confirmed) does not re-approve, even with a reason", () => {
    const p = amendOrder({ ...sent, status: "confirmed" }, grown, who("sourcing"), AT, RULES, undefined, REASON);
    expect(p.status).toBe("confirmed");
    expect(p.history.some((h) => h.text === REASON)).toBe(false);
  });
});

describe("R6 budget form edges", () => {
  const msg = (o: Partial<Record<keyof Budget, unknown>>) => BudgetSchema.safeParse({ ...budget, ...o }).error?.issues[0].message;
  it("empty season, 0, negative and fraction give the sentences", () => {
    expect(msg({ season: "" })).toBe("Enter a season, such as SS27.");
    expect(msg({ amountInr: -1 })).toBe("Enter a budget above zero.");
    expect(msg({ amountInr: 0.5 })).toBe("Enter whole rupees.");
    expect(msg({ amountInr: 1 })).toBeUndefined();
  });
  it("season is trimmed; 12 characters pass and 13 fail", () => {
    expect(BudgetSchema.parse({ ...budget, season: "  SS27  " }).season).toBe("SS27");
    expect(msg({ season: "A".repeat(12) })).toBeUndefined();
    expect(msg({ season: "A".repeat(13) })).toBe("Use at most 12 characters for the season.");
  });
  it("duplicate is found when the stored row is lower case and the input upper case", () => {
    expect(budgetProblem({ season: "SS27", departmentId: "d1" }, [{ id: "b1", season: "ss27", departmentId: "d1" }], "Unisex tops")).toBe(
      "SS27 · Unisex tops already has a budget. Change that one instead.",
    );
    expect(budgetProblem({ season: "AW27", departmentId: "d1" }, [{ id: "b1", season: "SS27", departmentId: "d1" }], "Unisex tops")).toBeNull();
    expect(budgetProblem({ season: "ss27", departmentId: "d1" }, [], "Unisex tops")).toBeNull();
  });
});

describe("PO schema budgetId", () => {
  it("parses without budgetId and rejects an empty one", () => {
    const plain = po();
    expect("budgetId" in plain).toBe(false);
    expect(PurchaseOrderSchema.safeParse(plain).success).toBe(true);
    expect(PurchaseOrderSchema.parse(po({ budgetId: "b1" })).budgetId).toBe("b1");
    expect(PurchaseOrderSchema.safeParse(po({ budgetId: "" })).success).toBe(false);
  });
});
