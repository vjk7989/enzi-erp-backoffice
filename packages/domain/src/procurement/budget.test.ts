import { describe, expect, it } from "vitest";

import type { ApprovalRule } from "./approvals";
import { BudgetSchema, budgetMeterText, budgetProblem, budgetUse, budgetValueInr, countsAgainstBudget, overBudgetReason, type Budget } from "./budget";
import { amendOrder, submitOrSend, withFounder, type Actor, type PoLine, type PurchaseOrder } from "./purchase-order";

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

describe("budgetValueInr", () => {
  it("is before GST, with charges, at the order's rate", () => {
    const p = po({ currency: "EUR", fxRate: 90.4, lines: [line({ qty: 155, rate: 100, taxPct: 18 })], charges: { freight: 300, insurance: 100, duty: 100, other: 40 } });
    expect(budgetValueInr(p)).toBe(1450016);
  });
  it("is net of discount and cancelled quantity", () => {
    expect(budgetValueInr(po({ lines: [line({ qty: 100, rate: 500, discountPct: 10, cancelledQty: 40 })] }))).toBe(27000);
  });
});

describe("budgetUse", () => {
  it("ignores drafts, cancelled and other budgets; pending counts", () => {
    const pos = [
      withValue(100, { id: "a", status: "draft", budgetId: "b1" }),
      withValue(200, { id: "b", status: "cancelled", budgetId: "b1" }),
      withValue(400, { id: "c", status: "pending-approval", budgetId: "b1" }),
      withValue(800, { id: "d", status: "received", budgetId: "b1" }),
      withValue(1600, { id: "e", status: "sent", budgetId: "other" }),
      withValue(3200, { id: "f", status: "sent" }),
    ];
    expect(budgetUse(budget, pos).committedInr).toBe(1200);
    expect(countsAgainstBudget(pos[2])).toBe(true);
    expect(countsAgainstBudget(pos[5])).toBe(false);
  });
  it("leaves the current order out of committed", () => {
    const cur = withValue(500, { id: "cur", status: "sent", budgetId: "b1" });
    expect(budgetUse(budget, [...committed, cur], cur)).toMatchObject({ committedInr: 1072000, thisInr: 500 });
  });
  it("exactly 0 left is not over, 1 rupee more is", () => {
    expect(budgetUse(budget, committed, withValue(128000)).over).toBe(false);
    expect(budgetUse(budget, committed, withValue(128001)).over).toBe(true);
  });
});

describe("meter text and reason", () => {
  const text = (v?: number) => budgetMeterText(LABEL, budgetUse(budget, committed, v === undefined ? undefined : withValue(v)));
  it("matches the worked sentences", () => {
    expect(text(150000)).toBe("SS27 · Unisex tops: 89 % committed, this order +13 %, over by ₹22,000");
    expect(text(100000)).toBe("SS27 · Unisex tops: 89 % committed, this order +8 %, 2 % left");
    expect(text(128000)).toBe("SS27 · Unisex tops: 89 % committed, this order +11 %, 0 % left");
    expect(text(128001)).toBe("SS27 · Unisex tops: 89 % committed, this order +11 %, over by ₹1");
  });
  it("without a current order", () => {
    expect(text()).toBe("SS27 · Unisex tops: 89 % committed, 11 % left");
    expect(budgetMeterText(LABEL, budgetUse({ ...budget, amountInr: 1000000 }, committed))).toBe("SS27 · Unisex tops: 107 % committed, over by ₹72,000");
  });
  it("the reason exists only when over", () => {
    expect(overBudgetReason(LABEL, budgetUse(budget, committed, withValue(150000)))).toBe("Over budget: SS27 · Unisex tops is over by ₹22,000 with this order, so the founder decides.");
    expect(overBudgetReason(LABEL, budgetUse(budget, committed, withValue(128000)))).toBeUndefined();
  });
});

describe("withFounder", () => {
  it("the five worked cases", () => {
    expect(withFounder([])).toEqual(["founder"]);
    expect(withFounder(["founder"])).toEqual(["founder"]);
    expect(withFounder(["founder", "finance"])).toEqual(["founder", "finance"]);
    expect(withFounder(["finance"])).toEqual(["finance", "founder"]);
    expect(withFounder(["finance", "finance", "finance"])).toEqual(["finance", "finance", "founder"]);
  });
});

describe("over budget on send", () => {
  const REASON = "Over budget: SS27 · Unisex tops is over by ₹22,000 with this order, so the founder decides.";
  const draft = po({ lines: [line({ qty: 300 })] }); // ₹1,57,500 with tax: below the rule
  it("is sent at once without a reason", () => {
    expect(submitOrSend(draft, RULES, who("sourcing"), AT).status).toBe("sent");
  });
  it("waits for the founder with a reason", () => {
    const p = submitOrSend(draft, RULES, who("sourcing"), AT, undefined, REASON);
    expect(p.status).toBe("pending-approval");
    expect(p.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(p.history.slice(0, 2).map((h) => h.text)).toEqual(["Sent for approval (founder)", REASON]);
  });
  it("adds the founder after the rule's levels", () => {
    const rules = [rule({ minValueInr: 100000, levels: ["finance"] })];
    expect(submitOrSend(draft, rules, who("sourcing"), AT, undefined, REASON).approval?.levels.map((l) => l.role)).toEqual(["finance", "founder"]);
  });
});

describe("over budget on amend", () => {
  const sent = po({ status: "sent", approvedTotalInr: 52500, revision: 0 });
  const grown = { lines: [line({ qty: 120 })] };
  const REASON = "Over budget: x is over by ₹1 with this order, so the founder decides.";
  it("a grown order goes to the founder with the reason", () => {
    const p = amendOrder(sent, grown, who("sourcing"), AT, RULES, undefined, REASON);
    expect(p.status).toBe("pending-approval");
    expect(p.history.slice(0, 3).map((h) => h.text)).toEqual(["Sent for approval (founder)", REASON, "Changed the order (revision 1)"]);
  });
  it("without a reason it stays sent as today", () => {
    expect(amendOrder(sent, grown, who("sourcing"), AT, RULES).status).toBe("sent");
  });
  it("a cut never re-approves", () => {
    const p = amendOrder(sent, { lines: [line({ qty: 80 })] }, who("sourcing"), AT, RULES, undefined, REASON);
    expect(p.status).toBe("sent");
    expect(p.history.some((h) => h.text === REASON)).toBe(false);
  });
});

describe("budget form rules", () => {
  const row = { id: "b1", season: "SS27", departmentId: "d1" };
  it("duplicate is case-insensitive and ignores itself", () => {
    expect(budgetProblem({ season: " ss27 ", departmentId: "d1" }, [row], "Unisex tops")).toBe("SS27 · Unisex tops already has a budget. Change that one instead.");
    expect(budgetProblem({ id: "b1", season: "ss27", departmentId: "d1" }, [row], "Unisex tops")).toBeNull();
    expect(budgetProblem({ season: "SS27", departmentId: "d2" }, [row], "Men tops")).toBeNull();
  });
  it("the schema gives the field sentences", () => {
    const msg = (o: Partial<Budget>) => BudgetSchema.safeParse({ ...budget, ...o }).error?.issues[0].message;
    expect(msg({ season: "  " })).toBe("Enter a season, such as SS27.");
    expect(msg({ departmentId: "" })).toBe("Choose a department.");
    expect(msg({ amountInr: 0 })).toBe("Enter a budget above zero.");
    expect(msg({ amountInr: 1.5 })).toBe("Enter whole rupees.");
    expect(msg({})).toBeUndefined();
  });
});
